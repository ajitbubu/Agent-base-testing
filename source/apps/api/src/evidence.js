import { createHmac } from "node:crypto";
import { nanoid } from "nanoid";
import { digest, verifySignature } from "./audit.js";
import { maskingEngine } from "./masking.js";
import { NotFoundError, ValidationError } from "./errors.js";

export const evidenceMetrics = { generationDurationMs: 0, verificationFailures: 0 };

const jsonBytes = (value) => Buffer.byteLength(JSON.stringify(value));
const jsonSafe = (value) => JSON.parse(JSON.stringify(value, (_key, item) => typeof item === "bigint" ? item.toString() : item));

export class EvidenceService {
  constructor(client, { organizationId, authContext, audit, signingKey = process.env.EVIDENCE_SIGNING_KEY, signingKeyId = process.env.EVIDENCE_SIGNING_KEY_ID || "unconfigured" } = {}) { Object.assign(this, { client, organizationId, authContext, audit, signingKey, signingKeyId }); }
  actorId() { return this.authContext.kind === "service" ? this.authContext.serviceAccountId || this.authContext.subjectId : this.authContext.userId || this.authContext.subjectId; }
  userId() { return this.authContext.kind === "user" ? this.authContext.userId || this.authContext.subjectId : null; }
  async ownedRun(runId) { return this.client.testRun.findFirst({ where: { id: runId, organizationId: this.organizationId }, include: { executionSnapshot: true, events: { orderBy: { id: "asc" } }, attempts: { orderBy: { attemptNumber: "asc" } }, artifacts: { orderBy: { createdAt: "asc" } }, executionPool: true } }); }

  async generate(runId) {
    const startedAt = performance.now();
    const run = await this.ownedRun(runId); if (!run) throw new NotFoundError("Test run");
    if (!["PASSED", "FAILED", "CANCELED", "TIMED_OUT", "DEAD_LETTERED"].includes(run.status)) throw new ValidationError("Evidence can be generated only after execution reaches a terminal state");
    const auditReferences = await this.client.auditEvent.findMany({ where: { organizationId: this.organizationId, projectId: run.projectId }, orderBy: { id: "desc" }, take: 100, select: { id: true, category: true, action: true, resourceType: true, resourceId: true, integrityHash: true, createdAt: true } });
    const rawArtifacts = [
      { name: "execution-snapshot.json", mediaType: "application/json", content: run.executionSnapshot || run.snapshot },
      { name: "status-timeline.json", mediaType: "application/json", content: run.events },
      { name: "attempts.json", mediaType: "application/json", content: run.attempts },
      { name: "result.json", mediaType: "application/json", content: { status: run.status, result: run.result, error: run.error } },
      { name: "execution-policy.json", mediaType: "application/json", content: { pool: run.executionPool ? { id: run.executionPool.id, type: run.executionPool.type, provider: run.executionPool.provider, namespace: run.executionPool.namespace, restrictedNetwork: run.executionPool.restrictedNetwork } : null } },
      { name: "identity.json", mediaType: "application/json", content: { initiatedByUserId: run.initiatedByUserId, initiatedByServiceAccountId: run.initiatedByServiceAccountId, organizationId: run.organizationId, projectId: run.projectId } },
      { name: "execution-artifacts.json", mediaType: "application/json", content: run.artifacts.map(({ id, name, contentType, sizeBytes, sha256, redacted, createdAt }) => ({ id, name, contentType, sizeBytes, sha256, redacted, createdAt })) },
      { name: "approval-state.json", mediaType: "application/json", content: { required: false, status: "not_configured" } },
      { name: "audit-references.json", mediaType: "application/json", content: auditReferences }
    ];
    const artifacts = rawArtifacts.map((item) => ({ ...item, content: jsonSafe(maskingEngine.forArtifact(item.content)) })).map((item) => ({ ...item, digest: digest(item.content), sizeBytes: jsonBytes(item.content) }));
    const generatedAt = new Date().toISOString();
    const manifest = { format: "aqp-evidence/v1", runId, organizationId: this.organizationId, projectId: run.projectId, generatedAt, workerRuntimeVersion: run.executionSnapshot?.workerRuntimeVersion, workerImageDigest: run.executionSnapshot?.workerImageDigest, artifacts: artifacts.map(({ name, mediaType, digest: hash, sizeBytes }) => ({ name, mediaType, algorithm: "sha256", digest: hash, sizeBytes })) };
    const bundleDigest = digest(manifest); const signature = this.signingKey ? createHmac("sha256", this.signingKey).update(bundleDigest).digest("base64url") : null;
    const existing = await this.client.evidenceBundle.findFirst({ where: { organizationId: this.organizationId, runId } });
    if (existing) { evidenceMetrics.generationDurationMs = Math.round(performance.now() - startedAt); return existing; }
    const bundleId = nanoid();
    const bundle = await this.client.$transaction(async (tx) => {
      const created = await tx.evidenceBundle.create({ data: { id: bundleId, organizationId: this.organizationId, projectId: run.projectId, runId, manifest, bundleDigest, signature, signingKeyId: signature ? this.signingKeyId : null, generatedBy: this.actorId() } });
      for (const item of artifacts) {
        const artifact = await tx.evidenceArtifact.create({ data: { id: nanoid(), bundleId, organizationId: this.organizationId, name: item.name, mediaType: item.mediaType, content: item.content, sizeBytes: BigInt(item.sizeBytes), masked: true } });
        await tx.artifactHash.create({ data: { id: nanoid(), organizationId: this.organizationId, artifactId: artifact.id, digest: item.digest } });
      }
      return created;
    });
    await this.audit?.record({ organizationId: this.organizationId, projectId: run.projectId, actorUserId: this.userId(), actorType: this.authContext.kind, category: "EVIDENCE", action: "EVIDENCE_BUNDLE_GENERATED", resourceType: "evidence_bundle", resourceId: bundle.id, metadata: { runId, bundleDigest } });
    evidenceMetrics.generationDurationMs = Math.round(performance.now() - startedAt);
    return bundle;
  }

  async byRun(runId) { const run = await this.ownedRun(runId); if (!run) throw new NotFoundError("Test run"); return this.client.evidenceBundle.findFirst({ where: { organizationId: this.organizationId, runId } }); }
  async get(bundleId) { const bundle = await this.client.evidenceBundle.findFirst({ where: { id: bundleId, organizationId: this.organizationId } }); if (!bundle) throw new NotFoundError("Evidence bundle"); return bundle; }
  async manifest(bundleId) { return (await this.get(bundleId)).manifest; }
  async verify(bundleId) {
    const bundle = await this.get(bundleId);
    const artifacts = await this.client.evidenceArtifact.findMany({ where: { organizationId: this.organizationId, bundleId }, orderBy: { createdAt: "asc" } });
    const hashes = await this.client.artifactHash.findMany({ where: { organizationId: this.organizationId, artifactId: { in: artifacts.map((item) => item.id) } } });
    const hashByArtifact = new Map(hashes.map((item) => [item.artifactId, item.digest]));
    const corrupted = artifacts.filter((item) => digest(item.content) !== hashByArtifact.get(item.id)).map((item) => item.name);
    const manifestValid = digest(bundle.manifest) === bundle.bundleDigest;
    const signatureValid = bundle.signature ? verifySignature(bundle.bundleDigest, bundle.signature, this.signingKey) : null;
    const verified = manifestValid && !corrupted.length && signatureValid !== false;
    if (!verified) evidenceMetrics.verificationFailures += 1;
    if (verified) await this.client.evidenceBundle.update({ where: { id: bundle.id }, data: { verifiedAt: new Date() } });
    return { verified, manifestValid, signatureValid, corruptedArtifacts: corrupted, bundleDigest: bundle.bundleDigest, signingKeyId: bundle.signingKeyId };
  }

  async download(bundleId, request = {}) {
    const bundle = await this.get(bundleId); const artifacts = await this.client.evidenceArtifact.findMany({ where: { organizationId: this.organizationId, bundleId }, orderBy: { createdAt: "asc" } });
    await this.audit?.record({ organizationId: this.organizationId, projectId: bundle.projectId, actorUserId: this.userId(), actorType: this.authContext.kind, category: "EVIDENCE", action: "EVIDENCE_DOWNLOADED", resourceType: "evidence_bundle", resourceId: bundleId, sourceIp: request.ip, requestId: request.requestId, metadata: { runId: bundle.runId } });
    return jsonSafe({ manifest: bundle.manifest, bundleDigest: bundle.bundleDigest, signature: bundle.signature, signingKeyId: bundle.signingKeyId, artifacts: artifacts.map((item) => ({ name: item.name, mediaType: item.mediaType, content: item.content })) });
  }
}
