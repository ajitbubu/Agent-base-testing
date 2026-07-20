import { nanoid } from "nanoid";
import { AppError, NotFoundError, ValidationError } from "./errors.js";
import { Permissions, requirePermission, requireProject } from "./authorization.js";
import { TERMINAL_STATUSES, assertTransition, retryDelayMs } from "./execution-state.js";
import { context, propagation, trace } from "@opentelemetry/api";
import { validateEgressPolicy } from "./execution-providers.js";
import { buildKubernetesJob, buildNetworkPolicy, signExecutionEnvelope } from "./execution-providers.js";
import { maskingEngine } from "./masking.js";
import { MeteringService } from "./production.js";

const tracer = trace.getTracer("aqp-execution");

const types = new Set(["FUNCTIONAL", "CONTRACT", "SECURITY", "PERFORMANCE", "GRAPHQL", "MESSAGING", "DATABASE", "BROWSER"]);
const defaultEngines = Object.freeze({ FUNCTIONAL: "rest-functional", CONTRACT: "contract", SECURITY: "security", PERFORMANCE: "performance", GRAPHQL: "graphql", MESSAGING: "messaging", DATABASE: "database", BROWSER: "browser-ui" });
// Execution types that are gated behind both a kill switch and a plan entitlement. Browser runs
// carry a full Chromium per run, so they are metered and entitled separately from HTTP engines.
const gatedTypes = ["SECURITY", "PERFORMANCE", "BROWSER"];
const serializeRun = (run) => ({ ...run, status: run.status.toLowerCase(), executionType: run.executionType.toLowerCase() });
const actorData = (auth) => auth.kind === "user" ? { initiatedByUserId: auth.subjectId } : { initiatedByServiceAccountId: auth.subjectId };

export function assertSecretReferencesOnly(value, path = "variables") {
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (key === "secretRef") continue;
    if (/(password|secret|token|credential|api.?key)/i.test(key) && !(child && typeof child === "object" && typeof child.secretRef === "string")) throw new ValidationError(`${path}.${key} must use { secretRef } rather than plaintext`);
    assertSecretReferencesOnly(child, `${path}.${key}`);
  }
}

export function collectSecretReferences(value, output = new Set()) {
  if (Array.isArray(value)) for (const item of value) collectSecretReferences(item, output);
  else if (value && typeof value === "object") for (const [key, child] of Object.entries(value)) key === "secretRef" && typeof child === "string" ? output.add(child) : collectSecretReferences(child, output);
  return [...output];
}

export class ExecutionService {
  constructor({ client, repository, queue, authContext, limits = {}, entitlementService, meteringService, regionRoutingService, featureFlagService }) { Object.assign(this, { client, repository, queue, auth: authContext, entitlementService, meteringService, regionRoutingService, featureFlagService }); this.limits = { concurrent: 10, perMinute: 60, daily: 1000, ...limits }; }

  async createRun(input, idempotencyKey) {
    if (!idempotencyKey) throw new ValidationError("Idempotency-Key header is required");
    const executionType = String(input.executionType || "functional").toUpperCase();
    if (!types.has(executionType)) throw new ValidationError("Unsupported executionType");
    const engineKey = input.engineId || defaultEngines[executionType];
    const engine = await this.client.testEngine.findFirst({ where: { OR: [{ id: engineKey }, { key: engineKey }], enabled: true } });
    const engineVersion = engine ? await this.client.engineVersion.findFirst({ where: { engineId: engine.id, enabled: true, deprecated: false, ...(input.engineVersion ? { version: input.engineVersion } : {}) }, orderBy: { version: "desc" } }) : null;
    if (process.env.NODE_ENV === "production") {
      if (!engineVersion || engineVersion.securityApprovalStatus !== "APPROVED" || engineVersion.vulnerabilityScanStatus !== "PASSED" || !engineVersion.signature || !/^sha256:[a-f0-9]{64}$/i.test(engineVersion.imageDigest || "")) throw new AppError("No approved and signed engine version is available", { status: 503, code: "ENGINE_UNAVAILABLE" });
      const approved = await this.client.engineRegistryEntry.findFirst({ where: { engineVersionId: engineVersion.id, enabled: true, status: "APPROVED", revokedAt: null, OR: [{ organizationId: this.auth.organizationId }, { organizationId: null }] } });
      if (!approved || approved.organizationAllowlist.length && !approved.organizationAllowlist.includes(this.auth.organizationId)) throw new AppError("Engine is not approved for this tenant", { status: 403, code: "ENGINE_NOT_ALLOWED" });
    }
    const test = await this.repository.getTestRecord(input.testId);
    if (!test?.versions[0]) throw new NotFoundError("Test");
    await requireProject(this.repository, this.auth, test.projectId, Permissions.RUN_EXECUTE);
    // Project-scoped global variables (roadmap E2): merged beneath the per-run
    // variables so a per-run value always overrides a global of the same name.
    // Secret references in globals are collected + gated exactly like per-run ones.
    const projectGlobals = (await this.client.project.findUnique({ where: { id: test.projectId }, select: { globalVariables: true } }))?.globalVariables || {};
    const mergedVariables = { ...projectGlobals, ...(input.variables || {}) };
    if (this.featureFlagService) {
      const flagContext = { organizationId: this.auth.organizationId, projectId: test.projectId, subjectId: this.auth.subjectId };
      await this.featureFlagService.assertEnabled("execution.enabled", flagContext);
      if (gatedTypes.includes(executionType)) await this.featureFlagService.assertEnabled(`${executionType.toLowerCase()}.enabled`, flagContext);
    }
    if (this.entitlementService) {
      if (gatedTypes.includes(executionType)) await this.entitlementService.assertEnabled(`${executionType.toLowerCase()}.testing`);
    }
    assertSecretReferencesOnly(mergedVariables);
    assertSecretReferencesOnly(input.environmentConfiguration || {}, "environmentConfiguration");
    const requestedSecretReferences = collectSecretReferences([mergedVariables, input.environmentConfiguration || {}, test.versions[0].definition]);
    if (requestedSecretReferences.length) {
      requirePermission(this.auth, Permissions.SECRET_USE, test.projectId);
      const secretRecords = await this.client.secretReference.findMany({ where: { organizationId: this.auth.organizationId, AND: [{ OR: [{ projectId: test.projectId }, { projectId: null }] }, { OR: [{ id: { in: requestedSecretReferences } }, { referenceUri: { in: requestedSecretReferences } }] }] } });
      if (secretRecords.length !== requestedSecretReferences.length) throw new NotFoundError("Secret reference");
      const now = new Date();
      if (secretRecords.some((secret) => secret.status !== "ACTIVE" || (secret.expiresAt && secret.expiresAt <= now))) throw new AppError("One or more secret references are unavailable", { status: 403, code: "SECRET_UNAVAILABLE" });
      if (this.auth.kind === "service" && secretRecords.some((secret) => !secret.allowedServiceAccounts.includes(this.auth.serviceAccountId || this.auth.subjectId))) throw new AppError("Service account is not assigned to one or more secret references", { status: 403, code: "SECRET_NOT_ASSIGNED" });
    }
    const existing = await this.client.testRun.findFirst({ where: { organizationId: this.auth.organizationId, idempotencyKey } });
    if (existing) return { run: serializeRun(existing), duplicate: true };
    const [active, recent, daily] = await Promise.all([
      this.client.testRun.count({ where: { organizationId: this.auth.organizationId, status: { in: ["QUEUED", "ASSIGNED", "RUNNING", "RETRYING"] } } }),
      this.client.testRun.count({ where: { organizationId: this.auth.organizationId, createdAt: { gte: new Date(Date.now() - 60000) } } }),
      this.client.testRun.count({ where: { organizationId: this.auth.organizationId, createdAt: { gte: new Date(Date.now() - 86400000) } } })
    ]);
    if (this.entitlementService) {
      await this.entitlementService.assertLimit("executions.concurrent", active);
      const monthly = await this.client.testRun.count({ where: { organizationId: this.auth.organizationId, createdAt: { gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1) } } });
      await this.entitlementService.assertLimit("executions.monthly", monthly);
      if (executionType === "SECURITY") { const scans = await this.client.testRun.count({ where: { organizationId: this.auth.organizationId, executionType: "SECURITY", createdAt: { gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1) } } }); await this.entitlementService.assertLimit("security-scans.monthly", scans); }
      if (executionType === "PERFORMANCE") { const requestedVuMinutes = Number(input.virtualUsers || input.performance?.virtualUsers || 1) * Number(input.durationSeconds || input.performance?.durationSeconds || Number(input.timeoutMs || 300000) / 1000) / 60; await this.entitlementService.assertMaximum("performance-vu-minutes.monthly", requestedVuMinutes); }
    }
    if (active >= this.limits.concurrent || recent >= this.limits.perMinute || daily >= this.limits.daily) throw new AppError("Execution rate limit or quota exceeded", { status: 429, code: "EXECUTION_QUOTA_EXCEEDED" });
    const assignment = await this.client.executionPoolAssignment.findFirst({ where: { organizationId: this.auth.organizationId, OR: [{ projectId: test.projectId }, { projectId: null }], pool: { enabled: true, capabilities: { has: executionType }, OR: [{ organizationId: this.auth.organizationId }, { organizationId: null, type: "SHARED" }] } }, include: { pool: { include: { networkPolicyProfile: true, resourceProfile: true } } }, orderBy: [{ priority: "desc" }, { createdAt: "asc" }] }).catch(() => null);
    const pool = assignment?.pool || null; const workerImageDigest = process.env.WORKER_IMAGE_DIGEST || null;
    if (process.env.NODE_ENV === "production" && pool?.provider === "KUBERNETES" && !/@sha256:[a-f0-9]{64}$/.test(workerImageDigest || "")) throw new AppError("Kubernetes execution requires an immutable worker image digest", { status: 503, code: "INVALID_EXECUTION_CONFIGURATION" });
    const effectiveEgressPolicy = validateEgressPolicy(pool?.networkPolicyProfile || { restricted: true, allowDns: true, egressAllowlist: [] }, { restrictedProduction: process.env.NODE_ENV === "production" && pool?.restrictedNetwork !== false });
    const route = this.regionRoutingService ? await this.regionRoutingService.select({ organizationId: this.auth.organizationId, projectId: test.projectId, requestedRegion: input.region, executionType, classification: input.classification, targetRegion: input.targetRegion, runnerRegion: input.runnerRegion }) : null;
    const runId = nanoid(); const jobId = nanoid(); const version = test.versions[0];
    const timeoutMs = Math.max(1000, Math.min(Number(input.timeoutMs || 300000), 3600000));
    let run;
    try {
      run = await this.client.$transaction(async (tx) => {
        const created = await tx.testRun.create({ data: { id: runId, organizationId: this.auth.organizationId, projectId: test.projectId, testCaseId: test.id, testVersionId: version.id, status: "QUEUED", executionType, executionRegion: route?.regionId, engineId: engine?.key || engineKey, engineVersion: engineVersion?.version || "1.0.0", protocol: input.protocol || engineVersion?.protocols?.[0] || null, idempotencyKey, poolId: pool?.id || null, snapshot: version.definition, variables: mergedVariables, timeoutAt: new Date(Date.now() + timeoutMs), agentRunId: input.agentRunId || null, ...actorData(this.auth) } });
        await tx.executionSnapshot.create({ data: { id: nanoid(), runId, organizationId: this.auth.organizationId, projectId: test.projectId, testDefinitionVersion: version.version, testDefinition: version.definition, environmentConfigurationVersion: input.environmentConfigurationVersion || null, environmentConfiguration: input.environmentConfiguration || {}, apiDefinitionVersion: input.apiDefinitionVersion || null, runtimeVariables: mergedVariables, secretReferences: requestedSecretReferences, workerRuntimeVersion: process.env.WORKER_RUNTIME_VERSION || "aqp-worker-local", workerImageDigest: engineVersion?.imageDigest || workerImageDigest, effectiveEgressPolicy, executionType, executionRegion: route?.regionId, engineId: engine?.key || engineKey, engineVersion: engineVersion?.version || "1.0.0", protocol: input.protocol || engineVersion?.protocols?.[0] || null, initiatingPrincipal: { kind: this.auth.kind, id: this.auth.subjectId } } });
        const traceContext = {}; propagation.inject(context.active(), traceContext);
        await tx.executionJob.create({ data: { id: jobId, runId, maxAttempts: Math.max(1, Math.min(Number(input.maxAttempts || 3), 10)), traceContext } });
        await tx.executionEvent.create({ data: { runId, type: "status", status: "QUEUED", progress: 0, payload: {} } });
        return created;
      });
    } catch (error) {
      if (error.code === "P2002") return { run: serializeRun(await this.client.testRun.findFirst({ where: { organizationId: this.auth.organizationId, idempotencyKey } })), duplicate: true };
      throw error;
    }
    await this.queue.enqueue(jobId).catch(() => {}); // PostgreSQL reconciliation guarantees recovery.
    if (this.meteringService) await this.meteringService.record({ meterKey: "executions", idempotencyKey: runId, projectId: test.projectId, source: "execution.created", dimensions: { executionType, engineId: engine?.key || engineKey, regionId: route?.regionId } });
    process.stdout.write(`${JSON.stringify({ level: "info", component: "control-plane", message: "execution queued", runId, jobId, organizationId: this.auth.organizationId, projectId: test.projectId })}\n`);
    return { run: serializeRun(run), duplicate: false };
  }

  // Data parameterization (roadmap E2): run one test over a data set — one run per
  // row, each row's variables layered over `input.variables` (row wins) and, inside
  // createRun, over the project globals. Deterministic per-row idempotency keys so a
  // retried matrix dedupes row-for-row rather than collapsing to a single run. This
  // is pure orchestration over createRun: every run still passes quota, secret, pool,
  // region, and metering gates individually.
  async createRunMatrix(input, dataset, idempotencyKey) {
    if (!idempotencyKey) throw new ValidationError("Idempotency-Key header is required");
    if (!Array.isArray(dataset) || dataset.length === 0) throw new ValidationError("dataset must be a non-empty array of variable rows");
    if (dataset.length > 100) throw new ValidationError("dataset is limited to 100 rows per matrix");
    if (dataset.some((row) => !row || typeof row !== "object" || Array.isArray(row))) throw new ValidationError("each dataset row must be an object of key/value pairs");
    const runs = [];
    for (const [index, row] of dataset.entries()) {
      const rowInput = { ...input, variables: { ...(input.variables || {}), ...row } };
      const result = await this.createRun(rowInput, `${idempotencyKey}:row:${index}`);
      runs.push({ index, ...result });
    }
    return { total: runs.length, runs };
  }

  async getRun(runId) {
    const run = await this.repository.getExecutionRun(runId);
    if (!run) throw new NotFoundError("Test run");
    requirePermission(this.auth, Permissions.RUN_READ, run.projectId); return serializeRun(run);
  }
  async listRuns(projectId) { await requireProject(this.repository, this.auth, projectId, Permissions.RUN_READ); return (await this.repository.listExecutionRuns(projectId)).map(serializeRun); }
  async events(runId, afterId = 0n) { const run = await this.getRun(runId); return this.repository.listExecutionEvents(run.id, afterId); }
  async cancel(runId) {
    const run = await this.repository.getExecutionRun(runId); if (!run) throw new NotFoundError("Test run");
    requirePermission(this.auth, Permissions.RUN_EXECUTE, run.projectId);
    if (TERMINAL_STATUSES.has(run.status)) return serializeRun(run);
    assertTransition(run.status, "CANCELED");
    const canceled = await this.client.$transaction(async (tx) => {
      const updated = await tx.testRun.update({ where: { id: run.id }, data: { status: "CANCELED", cancelRequestedAt: new Date(), completedAt: new Date() } });
      await tx.executionJob.update({ where: { runId: run.id }, data: { status: "CANCELED", leaseOwnerId: null, leaseExpiresAt: null } });
      await tx.executionEvent.create({ data: { runId: run.id, type: "status", status: "CANCELED", payload: {} } }); return updated;
    }); return serializeRun(canceled);
  }
}

export class ExecutionController {
  constructor({ client, queue, fetchImpl = fetch, leaseMs = 30000, heartbeatTtlMs = 30000, retryBaseMs = 1000, now = () => new Date(), providerResolver, envelopeSecret = process.env.EXECUTION_ENVELOPE_SECRET }) { Object.assign(this, { client, queue, fetchImpl, leaseMs, heartbeatTtlMs, retryBaseMs, now, providerResolver, envelopeSecret }); }
  log(level, message, context = {}) { process.stdout.write(`${JSON.stringify({ level, component: "execution-controller", message, ...context })}\n`); }
  async reconcile() {
    const now = this.now();
    if (this.providerResolver) {
      const canceledAttempts = await this.client.executionAttempt.findMany({ where: { completedAt: null, externalExecutionId: { not: null }, run: { status: "CANCELED" } }, include: { run: { include: { executionPool: true } } } });
      for (const attempt of canceledAttempts) {
        // CAS-claim the attempt (completedAt: null -> now) so with N controllers exactly one
        // finalizes and cancels each — no duplicate external cancels or double-writes.
        const claimed = await this.client.executionAttempt.updateMany({ where: { id: attempt.id, completedAt: null }, data: { completedAt: now, outcome: "CANCELED" } });
        if (!claimed.count) continue;
        const provider = this.providerResolver(attempt.provider);
        if (attempt.provider === "KUBERNETES" && provider) await provider.cancel({ namespace: attempt.run.executionPool.namespace, jobName: attempt.externalExecutionId }).catch((error) => this.log("warn", "job cleanup failed", { runId: attempt.runId, attemptId: attempt.id, poolId: attempt.run.poolId, error: error.message }));
      }
      const kubernetesPools = await this.client.executionPool.findMany({ where: { provider: "KUBERNETES", enabled: true } });
      const activeIds = new Set((await this.client.executionAttempt.findMany({ where: { provider: "KUBERNETES", completedAt: null, externalExecutionId: { not: null } }, select: { externalExecutionId: true } })).map((item) => item.externalExecutionId)); const provider = this.providerResolver("KUBERNETES");
      for (const pool of kubernetesPools) { const jobs = await provider.list({ namespace: pool.namespace }).catch(() => ({ items: [] })); for (const item of jobs.items || []) if (!activeIds.has(item.metadata.name)) await provider.cancel({ namespace: pool.namespace, jobName: item.metadata.name }).catch((error) => this.log("warn", "orphan job cleanup failed", { poolId: pool.id, error: error.message })); }
    }
    const expired = await this.client.executionJob.findMany({ where: { status: "LEASED", leaseExpiresAt: { lt: now } }, include: { run: true } });
    for (const job of expired) {
      // CAS-claim the expired lease by pushing leaseExpiresAt forward. With N controllers,
      // only the one whose conditional update matches (still LEASED and still expired) reclaims
      // it; the others see count 0 and skip, so no run is retried/dead-lettered twice per tick.
      const claimed = await this.client.executionJob.updateMany({ where: { id: job.id, status: "LEASED", leaseExpiresAt: { lt: now } }, data: { leaseExpiresAt: new Date(now.getTime() + this.leaseMs) } });
      if (!claimed.count) continue;
      await this.retryOrDeadLetter(job, "lease expired");
    }
    const ready = await this.client.executionJob.findMany({ where: { status: "READY", availableAt: { lte: now } }, select: { id: true } });
    for (const job of ready) await this.queue.enqueue(job.id);
    await this.client.workerInstance.updateMany({ where: { status: "ONLINE", lastHeartbeatAt: { lt: new Date(now.getTime() - this.heartbeatTtlMs) } }, data: { status: "OFFLINE" } });
    await this.client.runnerInstance.updateMany({ where: { status: "ONLINE", lastHeartbeatAt: { lt: new Date(now.getTime() - this.heartbeatTtlMs) } }, data: { status: "OFFLINE" } }).catch(() => {});
  }
  async tick() {
    const jobId = await this.queue.dequeue(1); if (!jobId) return false;
    const candidate = await this.client.executionJob.findUnique({ where: { id: jobId }, include: { run: { include: { executionSnapshot: true, executionPool: { include: { networkPolicyProfile: true, resourceProfile: true } } } } } });
    if (!candidate || candidate.status !== "READY") return this.tick();
    if (candidate.availableAt > this.now()) { await this.queue.enqueue(jobId); return false; }
    if (candidate.run.executionPool?.provider === "CUSTOMER_RUNNER") { await this.queue.enqueue(jobId); return false; }
    if (candidate.run.executionPool && this.providerResolver) return this.dispatchIsolated(candidate);
    const worker = await this.client.workerInstance.findFirst({ where: { status: "ONLINE", capabilities: { has: candidate.run.executionType }, lastHeartbeatAt: { gte: new Date(this.now().getTime() - this.heartbeatTtlMs) } }, orderBy: { activeJobs: "asc" } });
    if (!worker || worker.activeJobs >= worker.maxConcurrency) { await this.queue.enqueue(jobId); return false; }
    const leaseExpiresAt = new Date(this.now().getTime() + this.leaseMs);
    const claimed = await this.client.executionJob.updateMany({ where: { id: jobId, status: "READY" }, data: { status: "LEASED", leaseOwnerId: worker.id, leaseExpiresAt, attempts: { increment: 1 } } });
    if (!claimed.count) return this.tick();
    const job = await this.client.executionJob.findUnique({ where: { id: jobId }, include: { run: { include: { executionSnapshot: true } } } });
    await this.client.$transaction([this.client.testRun.update({ where: { id: job.runId }, data: { status: "ASSIGNED" } }), this.client.workerInstance.update({ where: { id: worker.id }, data: { activeJobs: { increment: 1 } } }), this.client.executionAttempt.create({ data: { id: nanoid(), runId: job.runId, workerId: worker.id, attemptNumber: job.attempts, leaseExpiresAt } }), this.client.executionEvent.create({ data: { runId: job.runId, type: "status", status: "ASSIGNED", payload: { workerId: worker.id, attempt: job.attempts } } })]);
    await this.dispatch(job, worker); return true;
  }
  async dispatchIsolated(candidate) {
    const pool = candidate.run.executionPool; const provider = this.providerResolver(pool.provider); if (!provider) throw new Error(`No execution provider for ${pool.provider}`);
    const leaseExpiresAt = new Date(candidate.run.timeoutAt); const claimed = await this.client.executionJob.updateMany({ where: { id: candidate.id, status: "READY" }, data: { status: "LEASED", leaseOwnerId: `provider:${pool.id}`, leaseExpiresAt, attempts: { increment: 1 } } }); if (!claimed.count) return this.tick();
    const job = await this.client.executionJob.findUnique({ where: { id: candidate.id }, include: { run: { include: { executionSnapshot: true, executionPool: { include: { networkPolicyProfile: true, resourceProfile: true } } } } } }); const attemptId = nanoid();
    await this.client.$transaction([this.client.testRun.update({ where: { id: job.runId }, data: { status: "RUNNING", startedAt: this.now() } }), this.client.executionAttempt.create({ data: { id: attemptId, runId: job.runId, attemptNumber: job.attempts, leaseExpiresAt, startedAt: this.now(), provider: pool.provider } }), this.client.executionEvent.create({ data: { runId: job.runId, type: "status", status: "RUNNING", payload: { attemptId, poolId: pool.id, provider: pool.provider } } })]);
    const payload = { runId: job.runId, jobId: job.id, attempt: job.attempts, deadline: job.run.timeoutAt.toISOString(), executionType: job.run.executionType.toLowerCase(), engineVersion: job.run.executionSnapshot.engineVersion, protocol: job.run.executionSnapshot.protocol, test: job.run.executionSnapshot.testDefinition, variables: job.run.executionSnapshot.runtimeVariables, configuration: job.run.executionSnapshot.environmentConfiguration, secretReferences: job.run.executionSnapshot.secretReferences };
    const envelope = signExecutionEnvelope(payload, this.envelopeSecret); const abort = AbortSignal.timeout(Math.max(1, job.run.timeoutAt.getTime() - this.now().getTime())); let result;
    try {
      if (pool.provider === "KUBERNETES") { const resource = pool.resourceProfile || { cpuRequest: "100m", cpuLimit: "1000m", memoryRequest: "128Mi", memoryLimit: "512Mi", ephemeralStorageLimit: "1Gi", activeDeadlineSeconds: 300, ttlSecondsAfterFinished: 300 }; const image = job.run.executionSnapshot.workerImageDigest || process.env.WORKER_IMAGE_DIGEST; const kubernetesJob = buildKubernetesJob({ runId: job.runId, attempt: job.attempts, namespace: pool.namespace, image, envelope, resources: resource }); const networkPolicy = buildNetworkPolicy({ namespace: pool.namespace, runId: job.runId, policy: job.run.executionSnapshot.effectiveEgressPolicy }); await provider.create({ job: kubernetesJob, networkPolicy }); await this.client.executionAttempt.update({ where: { id: attemptId }, data: { externalExecutionId: kubernetesJob.metadata.name } }); result = await provider.wait({ namespace: pool.namespace, jobName: kubernetesJob.metadata.name, signal: abort }); }
      else result = await provider.execute({ envelope, timeoutMs: Math.max(1, job.run.timeoutAt.getTime() - this.now().getTime()) });
      const latest = await this.client.testRun.findUnique({ where: { id: job.runId } }); if (latest.status === "CANCELED") return true; result = maskingEngine.forArtifact(result); const status = result.status === "passed" ? "PASSED" : "FAILED";
      await this.client.$transaction([this.client.testRun.update({ where: { id: job.runId }, data: { status, result, completedAt: this.now() } }), this.client.executionJob.update({ where: { id: job.id }, data: { status: "COMPLETED", leaseOwnerId: null, leaseExpiresAt: null } }), this.client.executionAttempt.update({ where: { id: attemptId }, data: { completedAt: this.now(), outcome: status } }), this.client.executionEvent.create({ data: { runId: job.runId, type: "status", status, progress: 100, payload: { attemptId, poolId: pool.id } } })]);
      await this.persistDomainResult(job, result, status);
      await this.recordTerminalUsage(job, result);
    } catch (error) { if (error.name === "TimeoutError") await this.finishTimedOut(job, error.message); else await this.retryOrDeadLetter(job, error.message); }
    this.log("info", "isolated execution attempt finished", { runId: job.runId, jobId: job.id, attemptId, poolId: pool.id, organizationId: job.run.organizationId, projectId: job.run.projectId }); return true;
  }
  async dispatch(job, worker) {
    const ctx = { runId: job.runId, jobId: job.id, workerId: worker.id, organizationId: job.run.organizationId, projectId: job.run.projectId };
    return tracer.startActiveSpan("execution.dispatch", { attributes: { "aqp.run.id": job.runId, "aqp.job.id": job.id, "aqp.worker.id": worker.id, "aqp.organization.id": job.run.organizationId, "aqp.project.id": job.run.projectId } }, propagation.extract(context.active(), job.traceContext || {}), async (span) => { try {
      const current = await this.client.testRun.findUnique({ where: { id: job.runId } }); if (current.status === "CANCELED") return;
      await this.client.$transaction([this.client.testRun.update({ where: { id: job.runId }, data: { status: "RUNNING", startedAt: current.startedAt || this.now() } }), this.client.executionAttempt.update({ where: { runId_attemptNumber: { runId: job.runId, attemptNumber: job.attempts } }, data: { startedAt: this.now() } }), this.client.executionEvent.create({ data: { runId: job.runId, type: "status", status: "RUNNING", progress: 1, payload: {} } })]);
      const remaining = Math.max(1, job.run.timeoutAt.getTime() - this.now().getTime());
      const snapshot = job.run.executionSnapshot;
      const headers = { "Content-Type": "application/json", "x-aqp-run-id": job.runId }; propagation.inject(context.active(), headers);
      const response = await this.fetchImpl(`${worker.endpoint}/execute`, { method: "POST", headers, signal: AbortSignal.timeout(remaining), body: JSON.stringify({ runId: job.runId, attempt: job.attempts, deadline: job.run.timeoutAt.toISOString(), executionType: job.run.executionType.toLowerCase(), engineVersion: snapshot.engineVersion, protocol: snapshot.protocol, test: snapshot.testDefinition, variables: snapshot.runtimeVariables, configuration: snapshot.environmentConfiguration, secretReferences: snapshot.secretReferences }) });
      if (!response.ok && response.status >= 500) throw new Error(`worker transient failure ${response.status}`);
      const result = maskingEngine.forArtifact(await response.json());
      const latest = await this.client.testRun.findUnique({ where: { id: job.runId } }); if (latest.status === "CANCELED") return;
      const status = result.status === "passed" ? "PASSED" : "FAILED"; assertTransition(latest.status, status);
      // CAS-claim the terminal transition: only the first attempt to finalize a still-non-terminal
      // run wins. A racing duplicate (retry overlap, or a second controller) sees count 0 and stops
      // before persistDomainResult/recordTerminalUsage, so side effects (e.g. security findings) are
      // emitted exactly once per run instead of once per racing attempt.
      const finalized = await this.client.$transaction(async (tx) => {
        const claimed = await tx.testRun.updateMany({ where: { id: job.runId, status: { notIn: [...TERMINAL_STATUSES] } }, data: { status, result, completedAt: this.now() } });
        if (!claimed.count) return false;
        await tx.executionJob.update({ where: { id: job.id }, data: { status: "COMPLETED", leaseOwnerId: null, leaseExpiresAt: null } });
        await tx.executionAttempt.update({ where: { runId_attemptNumber: { runId: job.runId, attemptNumber: job.attempts } }, data: { completedAt: this.now(), outcome: status } });
        await tx.executionEvent.create({ data: { runId: job.runId, type: "status", status, progress: 100, payload: { result } } });
        return true;
      });
      if (!finalized) return;
      await this.persistDomainResult(job, result, status);
      await this.recordTerminalUsage(job, result);
      this.log("info", "execution completed", ctx);
    } catch (error) {
      const timedOut = error.name === "TimeoutError" || this.now() >= job.run.timeoutAt;
      if (timedOut) await this.finishTimedOut(job, error.message); else await this.retryOrDeadLetter(job, error.message);
      this.log("warn", timedOut ? "execution timed out" : "execution attempt failed", { ...ctx, error: error.message });
    } finally { await this.client.workerInstance.updateMany({ where: { id: worker.id, activeJobs: { gt: 0 } }, data: { activeJobs: { decrement: 1 } } }); span.end(); } });
  }
  async persistDomainResult(job, result, status) {
    const tenant = { organizationId: job.run.organizationId, projectId: job.run.projectId };
    // Tenant identity comes only from the leased run. Worker-returned tenant IDs
    // are deliberately ignored.
    if (job.run.executionType === "SECURITY") {
      const scan = await this.client.securityScan.findFirst({ where: { runId: job.runId, ...tenant } }); if (!scan) return;
      await this.client.securityScan.update({ where: { id: scan.id }, data: { status, completedAt: this.now(), startedAt: job.run.startedAt || this.now() } });
      const findings = (result.findings || []).slice(0, 1000).map((finding) => ({ id: nanoid(), ...tenant, scanId: scan.id, fingerprint: String(finding.fingerprint || nanoid()), title: String(finding.title || "Security finding").slice(0, 500), description: String(finding.description || "").slice(0, 5000), severity: String(finding.severity || "MEDIUM").toUpperCase(), confidence: String(finding.confidence || "MEDIUM").toUpperCase(), category: String(finding.category || "OTHER"), owaspReferences: finding.owaspReferences || [], location: maskingEngine.forArtifact(finding.location || {}), evidence: maskingEngine.forArtifact(finding.evidence || {}), remediation: finding.remediation }));
      if (findings.length) await this.client.securityFinding.createMany({ data: findings, skipDuplicates: true });
    }
    if (job.run.executionType === "PERFORMANCE") {
      const performanceRun = await this.client.performanceRun.findFirst({ where: { runId: job.runId, ...tenant } }); if (!performanceRun) return; const summary = result.metrics || result.summary || {};
      const external = (result.artifacts || []).find((artifact) => artifact.type === "external_metrics");
      await this.client.performanceRun.update({ where: { id: performanceRun.id }, data: { status, metricsUri: external?.uri, completedAt: this.now(), startedAt: job.run.startedAt || this.now() } });
      await this.client.performanceSummary.upsert({ where: { performanceRunId: performanceRun.id }, update: { requestCount: Number(summary.requestCount || 0), errorRate: Number(summary.errorRate || 0), throughput: Number(summary.throughput || 0), latencyP50Ms: Number(summary.latencyP50Ms || 0), latencyP90Ms: Number(summary.latencyP90Ms || 0), latencyP95Ms: Number(summary.latencyP95Ms || 0), latencyP99Ms: Number(summary.latencyP99Ms || 0), bytesReceived: BigInt(Math.max(0, Number(summary.bytesReceived || 0))), bytesSent: BigInt(Math.max(0, Number(summary.bytesSent || 0))), checks: summary.checks || {} }, create: { id: nanoid(), ...tenant, performanceRunId: performanceRun.id, requestCount: Number(summary.requestCount || 0), errorRate: Number(summary.errorRate || 0), throughput: Number(summary.throughput || 0), latencyP50Ms: Number(summary.latencyP50Ms || 0), latencyP90Ms: Number(summary.latencyP90Ms || 0), latencyP95Ms: Number(summary.latencyP95Ms || 0), latencyP99Ms: Number(summary.latencyP99Ms || 0), bytesReceived: BigInt(Math.max(0, Number(summary.bytesReceived || 0))), bytesSent: BigInt(Math.max(0, Number(summary.bytesSent || 0))), checks: summary.checks || {} } });
    }
    if (job.run.executionType === "CONTRACT") await this.client.contractVerification.updateMany({ where: { runId: job.runId, ...tenant }, data: { status, pending: false, result, verifiedAt: this.now() } });
  }
  async recordTerminalUsage(job, result = {}) {
    const metering = new MeteringService(this.client, job.run.organizationId); const completedAt = this.now(); const startedAt = job.run.startedAt || job.run.createdAt || completedAt; const durationSeconds = Math.max(0, (completedAt - startedAt) / 1000); const common = { projectId: job.run.projectId, source: "execution.completed", dimensions: { executionType: job.run.executionType, regionId: job.run.executionRegion, engineId: job.run.engineId } };
    const records = [metering.record({ meterKey: "execution-duration", idempotencyKey: job.runId, quantity: durationSeconds, ...common }), metering.record({ meterKey: "compute", idempotencyKey: job.runId, quantity: Number(result.usage?.cpuSeconds || durationSeconds), ...common })];
    if (job.run.executionType === "SECURITY") records.push(metering.record({ meterKey: "security-scans", idempotencyKey: job.runId, quantity: 1, ...common }));
    if (job.run.executionType === "PERFORMANCE") records.push(metering.record({ meterKey: "performance", idempotencyKey: job.runId, quantity: Number(result.metrics?.virtualUserMinutes || 0), ...common }));
    // A browser run holds a Chromium pod for its whole duration, so it meters wall-clock seconds
    // rather than request count -- the generic compute meter understates it badly.
    if (job.run.executionType === "BROWSER") records.push(metering.record({ meterKey: "browser", idempotencyKey: job.runId, quantity: durationSeconds, ...common }));
    if (result.metrics?.bytesReceived || result.metrics?.bytesSent) records.push(metering.record({ meterKey: "transfer", idempotencyKey: job.runId, quantity: Number(result.metrics?.bytesReceived || 0) + Number(result.metrics?.bytesSent || 0), ...common }));
    await Promise.all(records).catch(() => {});
  }
  async finishTimedOut(job, message) {
    const current = await this.client.testRun.findUnique({ where: { id: job.runId } }); if (current.status === "CANCELED") return;
    await this.client.$transaction([this.client.testRun.update({ where: { id: job.runId }, data: { status: "TIMED_OUT", error: message, completedAt: this.now() } }), this.client.executionJob.update({ where: { id: job.id }, data: { status: "COMPLETED", lastError: message, leaseOwnerId: null, leaseExpiresAt: null } }), this.client.executionEvent.create({ data: { runId: job.runId, type: "status", status: "TIMED_OUT", payload: {} } })]);
  }
  async retryOrDeadLetter(job, message) {
    const current = await this.client.testRun.findUnique({ where: { id: job.runId } }); if (!current || TERMINAL_STATUSES.has(current.status)) return;
    if (job.attempts >= job.maxAttempts) {
      await this.client.$transaction([this.client.testRun.update({ where: { id: job.runId }, data: { status: "DEAD_LETTERED", error: message, completedAt: this.now() } }), this.client.executionJob.update({ where: { id: job.id }, data: { status: "DEAD_LETTERED", lastError: message, leaseOwnerId: null, leaseExpiresAt: null } }), this.client.deadLetterJob.upsert({ where: { runId: job.runId }, update: { reason: message, attempts: job.attempts }, create: { id: nanoid(), runId: job.runId, reason: message, attempts: job.attempts, payload: { jobId: job.id } } }), this.client.executionEvent.create({ data: { runId: job.runId, type: "status", status: "DEAD_LETTERED", payload: { reason: message } } })]); return;
    }
    const availableAt = new Date(this.now().getTime() + retryDelayMs(job.attempts, this.retryBaseMs));
    await this.client.$transaction([this.client.testRun.update({ where: { id: job.runId }, data: { status: "RETRYING" } }), this.client.executionJob.update({ where: { id: job.id }, data: { status: "READY", availableAt, lastError: message, leaseOwnerId: null, leaseExpiresAt: null } }), this.client.executionAttempt.updateMany({ where: { runId: job.runId, attemptNumber: job.attempts }, data: { completedAt: this.now(), outcome: "RETRY", error: message } }), this.client.executionEvent.create({ data: { runId: job.runId, type: "status", status: "RETRYING", payload: { nextAttemptAt: availableAt.toISOString() } } })]);
  }
}
