import { nanoid } from "nanoid";
import { validateGeneratedTest } from "./ai-validation.js";
import { NotFoundError, ValidationError, AuthorizationError } from "./errors.js";
import { AiGateway, aiMetrics } from "./ai-gateway.js";
import { TenantVectorStore } from "./rag.js";

const REVIEW_STATES = new Set(["DRAFT", "PENDING_REVIEW", "APPROVED", "REJECTED", "REVISED", "PUBLISHED", "ARCHIVED"]);
const transitions = { DRAFT: ["PENDING_REVIEW", "ARCHIVED"], PENDING_REVIEW: ["APPROVED", "REJECTED", "REVISED"], REVISED: ["PENDING_REVIEW", "ARCHIVED"], APPROVED: ["PUBLISHED", "REVISED", "ARCHIVED"], REJECTED: ["REVISED", "ARCHIVED"], PUBLISHED: ["ARCHIVED"] };

export function assertReviewTransition(from, to) { if (!REVIEW_STATES.has(to) || !(transitions[from] || []).includes(to)) throw new ValidationError(`Invalid AI review transition: ${from} -> ${to}`); }

export class AiGenerationService {
  constructor(client, { organizationId, authContext, repository, gateway = new AiGateway(client), audit } = {}) { this.client = client; this.organizationId = organizationId; this.auth = authContext; this.repository = repository; this.gateway = gateway; this.audit = audit; }
  async create(projectId, input, idempotencyKey) {
    const project = await this.repository.getProject(projectId); if (!project) throw new NotFoundError("Project");
    if (idempotencyKey) { const existing = await this.client.aiGenerationJob.findFirst({ where: { organizationId: this.organizationId, idempotencyKey } }); if (existing) return { job: existing, duplicate: true }; }
    const job = await this.client.aiGenerationJob.create({ data: { id: nanoid(), organizationId: this.organizationId, projectId, requestedBy: this.auth.subjectId, sourceType: input.sourceType || "operation", sourceId: input.sourceId, idempotencyKey, input, status: "QUEUED" } });
    await this.audit?.record({ organizationId: this.organizationId, actorUserId: this.auth.kind === "user" ? this.auth.subjectId : null, actorType: this.auth.kind, category: "AI", action: "ai.generation.queued", resourceType: "ai_generation", resourceId: job.id, projectId });
    return { job, duplicate: false };
  }
  async get(id) { const job = await this.client.aiGenerationJob.findFirst({ where: { id, organizationId: this.organizationId } }); if (!job) throw new NotFoundError("AI generation"); return job; }
  async cancel(id) { const job = await this.get(id); if (["SUCCEEDED", "FAILED", "CANCELED"].includes(job.status)) throw new ValidationError("AI generation can no longer be canceled"); const updated = await this.client.aiGenerationJob.update({ where: { id }, data: { cancelRequestedAt: new Date(), status: job.status === "QUEUED" ? "CANCELED" : job.status, completedAt: job.status === "QUEUED" ? new Date() : null } }); await this.audit?.record({ organizationId: this.organizationId, projectId: job.projectId, actorUserId: this.auth.kind === "user" ? this.auth.subjectId : null, actorType: this.auth.kind, category: "AI", action: "ai.generation.canceled", resourceType: "ai_generation", resourceId: id }); return updated; }
  async regenerate(id, idempotencyKey) { const job = await this.get(id); return this.create(job.projectId, { ...job.input, sourceType: job.sourceType, sourceId: job.sourceId, regeneratedFrom: job.id }, idempotencyKey); }
  async listReviews(projectId, status) { return this.client.aiGeneratedTest.findMany({ where: { organizationId: this.organizationId, ...(projectId ? { projectId } : {}), ...(status ? { status } : {}) }, orderBy: { updatedAt: "desc" } }); }
  async generated(id) { const item = await this.client.aiGeneratedTest.findFirst({ where: { id, organizationId: this.organizationId } }); if (!item) throw new NotFoundError("AI generated test"); const [version, versions, reviews] = await Promise.all([this.client.aiGeneratedTestVersion.findUnique({ where: { generatedTestId_version: { generatedTestId: id, version: item.currentVersion } } }), this.client.aiGeneratedTestVersion.findMany({ where: { generatedTestId: id }, orderBy: { version: "desc" } }), this.client.aiReviewRecord.findMany({ where: { generatedTestId: id, organizationId: this.organizationId }, orderBy: { createdAt: "desc" } })]); return { ...item, version, versions, reviews }; }
  async submit(id) { const item = await this.generated(id); assertReviewTransition(item.status, "PENDING_REVIEW"); return this.client.aiGeneratedTest.update({ where: { id }, data: { status: "PENDING_REVIEW" } }); }
  async review(id, action, { comments, rejectionReason, definition, elevatedApproval = false } = {}) {
    const item = await this.generated(id); const target = String(action).toUpperCase(); assertReviewTransition(item.status, target);
    if (["APPROVED", "PUBLISHED"].includes(target) && ["HIGH", "BLOCKED"].includes(item.riskLevel) && !elevatedApproval) throw new AuthorizationError("Elevated approval is required for high-risk AI output");
    let nextVersion = item.currentVersion;
    if (target === "REVISED") { if (!definition) throw new ValidationError("A revised definition is required"); const validation = validateGeneratedTest(definition, { allowDestructive: elevatedApproval }); if (!validation.valid) throw new ValidationError("Revised test failed validation", validation.errors); nextVersion += 1; await this.client.aiGeneratedTestVersion.create({ data: { id: nanoid(), generatedTestId: id, version: nextVersion, testDefinition: definition, sourceSnapshot: item.version.sourceSnapshot, changeSummary: comments || "Human reviewer revision", createdBy: this.auth.subjectId } }); }
    const updated = await this.client.aiGeneratedTest.update({ where: { id }, data: { status: target, currentVersion: nextVersion } });
    await this.client.aiReviewRecord.create({ data: { id: nanoid(), organizationId: this.organizationId, projectId: item.projectId, generatedTestId: id, reviewerId: this.auth.subjectId, action: target, comments, rejectionReason, fromVersion: item.currentVersion, toVersion: nextVersion, elevatedApproval } });
    await this.audit?.record({ organizationId: this.organizationId, projectId: item.projectId, actorUserId: this.auth.kind === "user" ? this.auth.subjectId : null, actorType: this.auth.kind, category: "AI", action: `ai.review.${target.toLowerCase()}`, resourceType: "ai_generated_test", resourceId: id, metadata: { fromVersion: item.currentVersion, toVersion: nextVersion, elevatedApproval } });
    return updated;
  }
  async publish(id, elevatedApproval = false) {
    const item = await this.generated(id); assertReviewTransition(item.status, "PUBLISHED");
    if (["HIGH", "BLOCKED"].includes(item.riskLevel) && !elevatedApproval) throw new AuthorizationError("Elevated approval is required for high-risk AI output");
    const saved = await this.repository.saveTest({ ...item.version.testDefinition, projectId: item.projectId });
    if (!saved) throw new NotFoundError("Project");
    await this.client.aiGeneratedTest.update({ where: { id }, data: { status: "PUBLISHED", publishedTestId: saved.id } });
    await this.client.aiReviewRecord.create({ data: { id: nanoid(), organizationId: this.organizationId, projectId: item.projectId, generatedTestId: id, reviewerId: this.auth.subjectId, action: "PUBLISHED", fromVersion: item.currentVersion, toVersion: item.currentVersion, elevatedApproval } });
    await this.audit?.record({ organizationId: this.organizationId, projectId: item.projectId, actorUserId: this.auth.kind === "user" ? this.auth.subjectId : null, actorType: this.auth.kind, category: "AI", action: "ai.review.published", resourceType: "test_case", resourceId: saved.id, metadata: { generatedTestId: id, candidateVersion: item.currentVersion, elevatedApproval } });
    return saved;
  }
  async rollback(id, version) {
    const item = await this.generated(id); if (item.status === "PUBLISHED") throw new ValidationError("Published tests are rolled back through normal test versioning"); const source = item.versions.find((candidate) => candidate.version === Number(version)); if (!source) throw new NotFoundError("AI generated test version");
    const nextVersion = item.currentVersion + 1; await this.client.aiGeneratedTestVersion.create({ data: { id: nanoid(), generatedTestId: id, version: nextVersion, testDefinition: source.testDefinition, sourceSnapshot: source.sourceSnapshot, changeSummary: `Rollback to candidate version ${source.version}`, createdBy: this.auth.subjectId } });
    const updated = await this.client.aiGeneratedTest.update({ where: { id }, data: { status: "REVISED", currentVersion: nextVersion } }); await this.client.aiReviewRecord.create({ data: { id: nanoid(), organizationId: this.organizationId, projectId: item.projectId, generatedTestId: id, reviewerId: this.auth.subjectId, action: "ROLLED_BACK", comments: `Restored candidate version ${source.version}`, fromVersion: item.currentVersion, toVersion: nextVersion } }); return updated;
  }
}

export class AiGenerationProcessor {
  constructor(client, { gateway = new AiGateway(client), vectorStore = new TenantVectorStore(client) } = {}) { this.client = client; this.gateway = gateway; this.vectorStore = vectorStore; }
  async tick(jobId) {
    const job = jobId ? await this.client.aiGenerationJob.findFirst({ where: { id: jobId, status: "QUEUED" } }) : await this.client.aiGenerationJob.findFirst({ where: { status: "QUEUED" }, orderBy: { createdAt: "asc" } });
    if (!job) return null; await this.client.aiGenerationJob.update({ where: { id: job.id }, data: { status: "RUNNING", progress: 10, startedAt: new Date() } });
    try {
      const policy = await this.gateway.policy(job.organizationId, job.projectId); const retrieved = job.input.retrievalQuery ? await this.vectorStore.retrieve({ organizationId: job.organizationId, projectId: job.projectId, query: job.input.retrievalQuery, allowedClassifications: policy?.allowedClassifications || [] }) : [];
      const result = await this.gateway.execute({ organizationId: job.organizationId, projectId: job.projectId, actorId: job.requestedBy, useCase: job.useCase, input: job.input, retrieved });
      const fresh = await this.client.aiGenerationJob.findUnique({ where: { id: job.id } }); if (fresh.cancelRequestedAt) return this.client.aiGenerationJob.update({ where: { id: job.id }, data: { status: "CANCELED", completedAt: new Date() } });
      const generated = [];
      for (const definition of result.output.tests || []) {
        const validation = validateGeneratedTest(definition, { operation: job.input.operation, allowDestructive: false });
        if (!validation.valid) { aiMetrics.validationFailures += 1; continue; }
        const id = nanoid(); const row = await this.client.aiGeneratedTest.create({ data: { id, organizationId: job.organizationId, projectId: job.projectId, generationId: job.id, status: "PENDING_REVIEW", confidenceScore: validation.confidence, riskLevel: validation.riskLevel, riskIndicators: validation.riskIndicators, rationale: result.output.rationale || "AI-generated candidate" } });
        await this.client.aiGeneratedTestVersion.create({ data: { id: nanoid(), generatedTestId: id, version: 1, testDefinition: definition, sourceSnapshot: { sourceType: job.sourceType, sourceId: job.sourceId, inputHash: result.requestId, createdAt: job.createdAt }, createdBy: job.requestedBy } }); generated.push(row);
      }
      if (!generated.length) { await this.client.aiResponse.updateMany({ where: { requestId: result.requestId, organizationId: job.organizationId }, data: { validationStatus: "TEST_SCHEMA_REJECTED" } }); throw new ValidationError("All AI-generated tests failed deterministic validation"); }
      await this.client.aiResponse.updateMany({ where: { requestId: result.requestId, organizationId: job.organizationId }, data: { validationStatus: "TEST_SCHEMA_VALID" } });
      await this.client.aiGenerationJob.update({ where: { id: job.id }, data: { status: "SUCCEEDED", progress: 100, requestId: result.requestId, completedAt: new Date() } }); return { jobId: job.id, generated };
    } catch (error) { await this.client.aiGenerationJob.update({ where: { id: job.id }, data: { status: "FAILED", error: String(error.message).slice(0, 1000), completedAt: new Date() } }); throw error; }
  }
}
