import { nanoid } from "nanoid";
import { digest } from "./audit.js";
import { NotFoundError, ValidationError } from "./errors.js";

export function selectRetentionPolicy(policies, { projectId, resourceType, classification, assignmentPolicyId } = {}) {
  const applicable = policies.filter((policy) => policy.enabled && policy.resourceType === resourceType && (!policy.classification || policy.classification === classification));
  if (assignmentPolicyId) { const assignment = applicable.find((policy) => policy.id === assignmentPolicyId); if (assignment) return { policy: assignment, source: "RESOURCE_ASSIGNMENT" }; }
  const project = applicable.filter((policy) => policy.projectId === projectId).sort((a, b) => b.priority - a.priority)[0];
  if (project) return { policy: project, source: "PROJECT" };
  const organization = applicable.filter((policy) => !policy.projectId).sort((a, b) => b.priority - a.priority)[0];
  return organization ? { policy: organization, source: "ORGANIZATION" } : { policy: null, source: "PLATFORM_DEFAULT" };
}

export function holdMatches(hold, resource) {
  if (hold.status !== "ACTIVE") return false;
  const scope = hold.scope || {};
  return (!hold.projectId || hold.projectId === resource.projectId) && (!scope.resourceType || scope.resourceType === resource.resourceType) && (!scope.resourceIds || scope.resourceIds.includes(resource.resourceId));
}

export class RetentionService {
  constructor(client, { organizationId, authContext, audit } = {}) { Object.assign(this, { client, organizationId, authContext, audit }); }
  actorId() { return this.authContext.kind === "service" ? this.authContext.serviceAccountId || this.authContext.subjectId : this.authContext.userId || this.authContext.subjectId; }
  async listPolicies() { return this.client.retentionPolicy.findMany({ where: { organizationId: this.organizationId }, orderBy: [{ projectId: "desc" }, { priority: "desc" }] }); }
  async createPolicy(input) { if (!input.name || !input.resourceType || !Number.isInteger(input.retainDays) || input.retainDays < 0) throw new ValidationError("name, resourceType, and a non-negative retainDays are required"); if (input.projectId && !await this.client.project.findFirst({ where: { id: input.projectId, organizationId: this.organizationId } })) throw new NotFoundError("Project"); const policy = await this.client.retentionPolicy.create({ data: { id: nanoid(), organizationId: this.organizationId, projectId: input.projectId || null, name: input.name, resourceType: input.resourceType, classification: input.classification, retainDays: input.retainDays, action: input.action || "DELETE", priority: input.priority || 0, metadata: input.metadata || {} } }); await this.auditPolicy("RETENTION_POLICY_CREATED", policy); return policy; }
  async updatePolicy(id, input) { const existing = await this.client.retentionPolicy.findFirst({ where: { id, organizationId: this.organizationId } }); if (!existing) throw new NotFoundError("Retention policy"); const allowed = Object.fromEntries(Object.entries(input).filter(([key]) => ["name", "retainDays", "action", "priority", "enabled", "classification", "metadata"].includes(key))); const policy = await this.client.retentionPolicy.update({ where: { id }, data: allowed }); await this.auditPolicy("RETENTION_POLICY_UPDATED", policy, existing); return policy; }
  async assign(id, input) { const policy = await this.client.retentionPolicy.findFirst({ where: { id, organizationId: this.organizationId } }); if (!policy) throw new NotFoundError("Retention policy"); return this.client.retentionAssignment.upsert({ where: { organizationId_resourceType_resourceId: { organizationId: this.organizationId, resourceType: input.resourceType, resourceId: input.resourceId } }, update: { policyId: id }, create: { id: nanoid(), organizationId: this.organizationId, policyId: id, resourceType: input.resourceType, resourceId: input.resourceId } }); }
  async createHold(input) { if (!input.name || !input.reason || !input.scope) throw new ValidationError("name, reason, and scope are required"); const hold = await this.client.legalHold.create({ data: { id: nanoid(), organizationId: this.organizationId, projectId: input.projectId || null, name: input.name, reason: input.reason, scope: input.scope, createdBy: this.actorId() } }); await this.auditPolicy("LEGAL_HOLD_CREATED", hold); return hold; }
  async updateHold(id, input) { const hold = await this.client.legalHold.findFirst({ where: { id, organizationId: this.organizationId } }); if (!hold) throw new NotFoundError("Legal hold"); return this.client.legalHold.update({ where: { id }, data: { ...(input.name ? { name: input.name } : {}), ...(input.reason ? { reason: input.reason } : {}), ...(input.scope ? { scope: input.scope } : {}) } }); }
  async releaseHold(id) { const hold = await this.client.legalHold.findFirst({ where: { id, organizationId: this.organizationId } }); if (!hold) throw new NotFoundError("Legal hold"); const released = await this.client.legalHold.update({ where: { id }, data: { status: "RELEASED", releasedAt: new Date(), releasedBy: this.actorId() } }); await this.auditPolicy("LEGAL_HOLD_RELEASED", released, hold); return released; }

  async evaluate({ now = new Date() } = {}) {
    const [policies, holds, assignments, runs] = await Promise.all([this.listPolicies(), this.client.legalHold.findMany({ where: { organizationId: this.organizationId, status: "ACTIVE" } }), this.client.retentionAssignment.findMany({ where: { organizationId: this.organizationId } }), this.client.testRun.findMany({ where: { organizationId: this.organizationId }, select: { id: true, projectId: true, createdAt: true } })]);
    let queued = 0; let preserved = 0;
    for (const run of runs) {
      const resource = { resourceType: "test_run", resourceId: run.id, projectId: run.projectId };
      if (holds.some((hold) => holdMatches(hold, resource))) { preserved += 1; continue; }
      const assignment = assignments.find((item) => item.resourceType === resource.resourceType && item.resourceId === resource.resourceId);
      const selected = selectRetentionPolicy(policies, { ...resource, assignmentPolicyId: assignment?.policyId });
      if (!selected.policy) continue;
      const expiresAt = new Date(run.createdAt.getTime() + selected.policy.retainDays * 86400000);
      if (expiresAt > now) continue;
      await this.client.retentionJob.upsert({ where: { id: `retention-${run.id}` }, update: {}, create: { id: `retention-${run.id}`, organizationId: this.organizationId, policyId: selected.policy.id, resourceType: resource.resourceType, resourceId: resource.resourceId, scheduledAt: now } });
      queued += 1;
    }
    return { evaluated: runs.length, queued, preservedByLegalHold: preserved };
  }

  async processJob(jobId) {
    const job = await this.client.retentionJob.findFirst({ where: { id: jobId, organizationId: this.organizationId } }); if (!job) throw new NotFoundError("Retention job");
    const run = job.resourceType === "test_run" ? await this.client.testRun.findFirst({ where: { id: job.resourceId, organizationId: this.organizationId } }) : null;
    const holds = await this.client.legalHold.findMany({ where: { organizationId: this.organizationId, status: "ACTIVE" } });
    if (holds.some((hold) => holdMatches(hold, { resourceType: job.resourceType, resourceId: job.resourceId, projectId: run?.projectId }))) return this.client.retentionJob.update({ where: { id: job.id }, data: { status: "PRESERVED", completedAt: new Date() } });
    try {
      if (run) { await this.client.executionSnapshot.deleteMany({ where: { runId: run.id } }); await this.client.testRun.delete({ where: { id: run.id } }); }
      const manifest = { jobId, resourceType: job.resourceType, resourceIdHash: digest(job.resourceId), method: "database-delete-and-provider-lifecycle", completedAt: new Date().toISOString() };
      const certificate = await this.client.deletionCertificate.create({ data: { id: nanoid(), organizationId: this.organizationId, jobId, resourceType: job.resourceType, resourceIdHash: manifest.resourceIdHash, method: manifest.method, result: "DELETED", manifest, digest: digest(manifest) } });
      await this.client.retentionJob.update({ where: { id: job.id }, data: { status: "COMPLETE", attempts: { increment: 1 }, completedAt: new Date() } }); return certificate;
    } catch { return this.client.retentionJob.update({ where: { id: job.id }, data: { status: "RETRYING", attempts: { increment: 1 }, error: "Deletion failed; retry scheduled" } }); }
  }
  async jobs() { return this.client.retentionJob.findMany({ where: { organizationId: this.organizationId }, orderBy: { createdAt: "desc" } }); }
  async certificates() { return this.client.deletionCertificate.findMany({ where: { organizationId: this.organizationId }, orderBy: { signedAt: "desc" } }); }
  async auditPolicy(action, resource, previousValue) { return this.audit?.record({ organizationId: this.organizationId, projectId: resource.projectId, actorUserId: this.authContext.kind === "user" ? this.authContext.userId || this.authContext.subjectId : null, actorType: this.authContext.kind, category: "RETENTION", action, resourceType: resource.scope ? "legal_hold" : "retention_policy", resourceId: resource.id, previousValue, newValue: resource }); }
}
