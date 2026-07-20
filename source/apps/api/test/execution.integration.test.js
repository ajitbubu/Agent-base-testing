import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { TenantRepository } from "../src/repository.js";
import { ExecutionController, ExecutionService } from "../src/execution.js";
import { InMemoryExecutionQueue } from "../src/queue.js";

const enabled = process.env.RUN_DATABASE_INTEGRATION === "1"; const prisma = enabled ? new PrismaClient() : null;
const owner = { kind: "user", subjectId: "exec-owner", organizationId: "exec-org", organizationRole: "OWNER", projectRoles: [] };
let repository; let queue; let service;
const passedResponse = () => ({ ok: true, status: 200, json: async () => ({ status: "passed", steps: [] }) });
const cleanup = async () => {
  await prisma.deadLetterJob.deleteMany({ where: { run: { organizationId: { in: ["exec-org", "other-org"] } } } });
  await prisma.executionAttempt.deleteMany({ where: { run: { organizationId: { in: ["exec-org", "other-org"] } } } });
  await prisma.executionEvent.deleteMany({ where: { run: { organizationId: { in: ["exec-org", "other-org"] } } } });
  await prisma.executionJob.deleteMany({ where: { run: { organizationId: { in: ["exec-org", "other-org"] } } } });
  await prisma.executionSnapshot.deleteMany({ where: { organizationId: { in: ["exec-org", "other-org"] } } });
  await prisma.testRun.deleteMany({ where: { organizationId: { in: ["exec-org", "other-org"] } } });
  await prisma.workerInstance.deleteMany({ where: { id: "worker-1" } });
  await prisma.testVersion.deleteMany({ where: { testCase: { project: { organizationId: { in: ["exec-org", "other-org"] } } } } });
  await prisma.testCase.deleteMany({ where: { project: { organizationId: { in: ["exec-org", "other-org"] } } } });
  await prisma.apiDefinition.deleteMany({ where: { project: { organizationId: { in: ["exec-org", "other-org"] } } } });
  await prisma.projectRoleAssignment.deleteMany({ where: { project: { organizationId: { in: ["exec-org", "other-org"] } } } });
  await prisma.organizationMembership.deleteMany({ where: { organizationId: { in: ["exec-org", "other-org"] } } });
  await prisma.serviceAccountToken.deleteMany({ where: { serviceAccount: { organizationId: { in: ["exec-org", "other-org"] } } } });
  await prisma.serviceAccount.deleteMany({ where: { organizationId: { in: ["exec-org", "other-org"] } } });
  await prisma.project.deleteMany({ where: { organizationId: { in: ["exec-org", "other-org"] } } });
  await prisma.user.deleteMany({ where: { id: "exec-owner" } });
  await prisma.executionPoolAssignment.deleteMany({ where: { organizationId: { in: ["exec-org", "other-org"] } } });
  await prisma.executionPool.deleteMany({ where: { organizationId: { in: ["exec-org", "other-org"] } } });
  await prisma.organization.deleteMany({ where: { id: { in: ["exec-org", "other-org"] } } });
};

before(async () => {
  if (!enabled) return;
  await cleanup();
  await prisma.organization.createMany({ data: [{ id: "exec-org", name: "Execution Org" }, { id: "other-org", name: "Other" }] });
  await prisma.project.create({ data: { id: "exec-project", organizationId: "exec-org", name: "Execution" } });
  await prisma.user.create({ data: { id: "exec-owner", issuer: "test", subject: "exec-owner" } }); await prisma.organizationMembership.create({ data: { organizationId: "exec-org", userId: "exec-owner", role: "OWNER" } });
  await prisma.testCase.create({ data: { id: "exec-test", projectId: "exec-project", name: "Async" } }); await prisma.testVersion.create({ data: { id: "exec-version", testCaseId: "exec-test", version: 1, definition: { name: "Async", steps: [{ id: "step", request: { method: "GET", url: "https://example.test" } }] } } });
  await prisma.workerInstance.create({ data: { id: "worker-1", endpoint: "http://worker", runtimeVersion: "test", capabilities: ["FUNCTIONAL", "CONTRACT", "SECURITY", "PERFORMANCE"], maxConcurrency: 1 } });
  repository = new TenantRepository(prisma, "exec-org"); queue = new InMemoryExecutionQueue(); service = new ExecutionService({ client: prisma, repository, queue, authContext: owner, limits: { concurrent: 100, daily: 1000 } });
});
after(async () => { if (!prisma) return; await cleanup(); await prisma.$disconnect(); });
async function create(key, extra = {}) { return (await service.createRun({ testId: "exec-test", ...extra }, key)).run; }
async function makeReady(runId) { await prisma.executionJob.update({ where: { runId }, data: { availableAt: new Date(0) } }); const job = await prisma.executionJob.findUnique({ where: { runId } }); await queue.enqueue(job.id); }

test("successful asynchronous execution persists terminal result and events", { skip: !enabled }, async () => {
  const run = await create("success"); const controller = new ExecutionController({ client: prisma, queue, fetchImpl: passedResponse }); assert.equal(await controller.tick(), true);
  const stored = await prisma.testRun.findUnique({ where: { id: run.id } }); assert.equal(stored.status, "PASSED"); assert.equal((await prisma.executionEvent.count({ where: { runId: run.id } })) >= 4, true);
});
test("duplicate idempotency key returns the original run", { skip: !enabled }, async () => { const first = await create("duplicate"); const second = await service.createRun({ testId: "exec-test" }, "duplicate"); assert.equal(second.run.id, first.id); assert.equal(second.duplicate, true); await service.cancel(first.id); });
test("cancellation before assignment is terminal", { skip: !enabled }, async () => { const run = await create("cancel-before"); assert.equal((await service.cancel(run.id)).status, "canceled"); assert.equal((await prisma.executionJob.findUnique({ where: { runId: run.id } })).status, "CANCELED"); });
test("cancellation during execution wins over a late worker result", { skip: !enabled }, async () => {
  const run = await create("cancel-during"); let release; const fetchImpl = () => new Promise((resolve) => { release = () => resolve(passedResponse()); }); const controller = new ExecutionController({ client: prisma, queue, fetchImpl }); const processing = controller.tick();
  while ((await prisma.testRun.findUnique({ where: { id: run.id } })).status !== "RUNNING") await new Promise((resolve) => setTimeout(resolve, 5)); await service.cancel(run.id); release(); await processing; assert.equal((await prisma.testRun.findUnique({ where: { id: run.id } })).status, "CANCELED");
});
test("worker unavailable leaves durable work queued", { skip: !enabled }, async () => { await prisma.workerInstance.update({ where: { id: "worker-1" }, data: { status: "OFFLINE" } }); const run = await create("unavailable"); const controller = new ExecutionController({ client: prisma, queue, fetchImpl: passedResponse }); assert.equal(await controller.tick(), false); assert.equal((await prisma.testRun.findUnique({ where: { id: run.id } })).status, "QUEUED"); await service.cancel(run.id); await prisma.workerInstance.update({ where: { id: "worker-1" }, data: { status: "ONLINE", lastHeartbeatAt: new Date() } }); });
test("transient worker failure retries with exponential backoff then succeeds", { skip: !enabled }, async () => { const run = await create("retry", { maxAttempts: 3 }); let calls = 0; const controller = new ExecutionController({ client: prisma, queue, retryBaseMs: 1, fetchImpl: async () => { if (!calls++) throw new Error("temporary"); return passedResponse(); } }); await controller.tick(); assert.equal((await prisma.testRun.findUnique({ where: { id: run.id } })).status, "RETRYING"); await makeReady(run.id); await controller.tick(); assert.equal((await prisma.testRun.findUnique({ where: { id: run.id } })).status, "PASSED"); });
test("hard timeout records timed_out", { skip: !enabled }, async () => { const run = await create("timeout", { timeoutMs: 1000 }); await prisma.testRun.update({ where: { id: run.id }, data: { timeoutAt: new Date(Date.now() - 1) } }); const error = new DOMException("timed out", "TimeoutError"); const controller = new ExecutionController({ client: prisma, queue, fetchImpl: async () => { throw error; } }); await controller.tick(); assert.equal((await prisma.testRun.findUnique({ where: { id: run.id } })).status, "TIMED_OUT"); });

// E2 — project globals merge into the run snapshot; the per-run value overrides the global.
test("project global variables merge into the run; per-run overrides", { skip: !enabled }, async () => {
  await prisma.project.update({ where: { id: "exec-project" }, data: { globalVariables: { baseUrl: "https://global.test", region: "eu" } } });
  const run = await create("globals", { variables: { region: "us" } });
  const snap = await prisma.executionSnapshot.findUnique({ where: { runId: run.id } });
  assert.equal(snap.runtimeVariables.baseUrl, "https://global.test"); // inherited from the global
  assert.equal(snap.runtimeVariables.region, "us");                   // per-run wins over the global
  await service.cancel(run.id);
  await prisma.project.update({ where: { id: "exec-project" }, data: { globalVariables: {} } });
});

// E2 — data parameterization: one run per dataset row, row variables layered on top.
test("createRunMatrix creates one run per dataset row with row-merged variables", { skip: !enabled }, async () => {
  const { runs, total } = await service.createRunMatrix({ testId: "exec-test", variables: { env: "base" } }, [{ userId: "1" }, { userId: "2", env: "prod" }], "matrix");
  assert.equal(total, 2);
  const s0 = await prisma.executionSnapshot.findUnique({ where: { runId: runs[0].run.id } });
  const s1 = await prisma.executionSnapshot.findUnique({ where: { runId: runs[1].run.id } });
  assert.equal(s0.runtimeVariables.userId, "1"); assert.equal(s0.runtimeVariables.env, "base");
  assert.equal(s1.runtimeVariables.userId, "2"); assert.equal(s1.runtimeVariables.env, "prod");
  for (const r of runs) await service.cancel(r.run.id);
});
test("max attempts moves a job to the dead-letter table", { skip: !enabled }, async () => { const run = await create("dead-letter", { maxAttempts: 1 }); const controller = new ExecutionController({ client: prisma, queue, fetchImpl: async () => { throw new Error("permanent"); } }); await controller.tick(); assert.equal((await prisma.testRun.findUnique({ where: { id: run.id } })).status, "DEAD_LETTERED"); assert.ok(await prisma.deadLetterJob.findUnique({ where: { runId: run.id } })); });
test("abandoned lease recovery retries expired jobs", { skip: !enabled }, async () => { const run = await create("abandoned"); const job = await prisma.executionJob.findUnique({ where: { runId: run.id } }); await prisma.testRun.update({ where: { id: run.id }, data: { status: "RUNNING" } }); await prisma.executionJob.update({ where: { id: job.id }, data: { status: "LEASED", attempts: 1, leaseOwnerId: "worker-1", leaseExpiresAt: new Date(0) } }); const controller = new ExecutionController({ client: prisma, queue, retryBaseMs: 1 }); await controller.reconcile(); assert.equal((await prisma.testRun.findUnique({ where: { id: run.id } })).status, "RETRYING"); });
test("concurrent controllers reclaim an expired lease exactly once", { skip: !enabled }, async () => {
  const run = await create("concurrent-reclaim");
  const job = await prisma.executionJob.findUnique({ where: { runId: run.id } });
  await prisma.testRun.update({ where: { id: run.id }, data: { status: "RUNNING" } });
  await prisma.executionJob.update({ where: { id: job.id }, data: { status: "LEASED", attempts: 1, leaseOwnerId: "worker-1", leaseExpiresAt: new Date(0) } });
  const a = new ExecutionController({ client: prisma, queue, retryBaseMs: 1 });
  const b = new ExecutionController({ client: prisma, queue, retryBaseMs: 1 });
  await Promise.all([a.reconcile(), b.reconcile()]);
  assert.equal((await prisma.testRun.findUnique({ where: { id: run.id } })).status, "RETRYING");
  // The CAS lease-reclaim guarantees exactly one controller retries the job — without it both would.
  assert.equal(await prisma.executionEvent.count({ where: { runId: run.id, status: "RETRYING" } }), 1);
  await service.cancel(run.id);
});
test("concurrent terminal finalization emits side effects exactly once", { skip: !enabled }, async () => {
  const run = await create("concurrent-finalize");
  const jobRow = await prisma.executionJob.findUnique({ where: { runId: run.id } });
  await prisma.testRun.update({ where: { id: run.id }, data: { status: "RUNNING", startedAt: new Date() } });
  await prisma.executionJob.update({ where: { id: jobRow.id }, data: { status: "LEASED", attempts: 1, leaseOwnerId: "worker-1", leaseExpiresAt: new Date(Date.now() + 60000) } });
  await prisma.executionAttempt.create({ data: { id: `attempt-${run.id}-1`, runId: run.id, workerId: "worker-1", attemptNumber: 1, leaseExpiresAt: new Date(Date.now() + 60000) } });
  const job = await prisma.executionJob.findUnique({ where: { id: jobRow.id }, include: { run: { include: { executionSnapshot: true } } } });
  const worker = { id: "worker-1", endpoint: "http://worker" };
  const controller = new ExecutionController({ client: prisma, queue, fetchImpl: passedResponse });
  await Promise.all([controller.dispatch(job, worker), controller.dispatch(job, worker)]);
  assert.equal((await prisma.testRun.findUnique({ where: { id: run.id } })).status, "PASSED");
  // Exactly one terminal event — the CAS terminal claim stops the racing attempt from re-emitting.
  assert.equal(await prisma.executionEvent.count({ where: { runId: run.id, status: "PASSED" } }), 1);
});
test("queue restart reconciliation restores ready PostgreSQL jobs", { skip: !enabled }, async () => { const run = await create("queue-restart"); const restarted = new InMemoryExecutionQueue(); const controller = new ExecutionController({ client: prisma, queue: restarted }); await controller.reconcile(); assert.equal((await restarted.depth()) > 0, true); assert.ok(await prisma.executionJob.findUnique({ where: { runId: run.id } })); });
test("worker heartbeat expiration marks workers offline", { skip: !enabled }, async () => { await prisma.workerInstance.update({ where: { id: "worker-1" }, data: { status: "ONLINE", lastHeartbeatAt: new Date(0) } }); const controller = new ExecutionController({ client: prisma, queue, heartbeatTtlMs: 10 }); await controller.reconcile(); assert.equal((await prisma.workerInstance.findUnique({ where: { id: "worker-1" } })).status, "OFFLINE"); });
test("cross-tenant run access is hidden and viewer cancellation is denied", { skip: !enabled }, async () => { const run = await create("authorization"); const other = new ExecutionService({ client: prisma, repository: new TenantRepository(prisma, "other-org"), queue, authContext: { ...owner, organizationId: "other-org" } }); await assert.rejects(() => other.getRun(run.id), /not found/); const viewer = new ExecutionService({ client: prisma, repository, queue, authContext: { kind: "user", subjectId: "viewer", organizationId: "exec-org", organizationRole: null, projectRoles: [{ projectId: "exec-project", role: "VIEWER" }] } }); await assert.rejects(() => viewer.cancel(run.id), /Insufficient permission/); });

// Browser engine Phase A, Lane A (T1). Capability matching is the only thing keeping a Chromium
// run off a LOCAL_DOCKER pool, which cannot enforce the per-run egress policy that is the entire
// isolation boundary for a --no-sandbox browser. Both directions are asserted: a BROWSER run must
// land on the browser pool, and a non-browser run must never land there despite its higher priority.
test("BROWSER runs route to a browser-capable pool and never to a non-browser one", { skip: !enabled }, async () => {
  await prisma.executionPool.create({ data: { id: "pool-exec-browser", organizationId: "exec-org", name: "Browser", type: "TENANT", provider: "KUBERNETES", capabilities: ["BROWSER"], namespace: "exec-browser", restrictedNetwork: true } });
  await prisma.executionPool.create({ data: { id: "pool-exec-http", organizationId: "exec-org", name: "HTTP", type: "TENANT", provider: "LOCAL_DOCKER", capabilities: ["FUNCTIONAL"], namespace: "exec-http", restrictedNetwork: true } });
  // The browser pool deliberately outranks the HTTP pool, so a passing FUNCTIONAL assertion below
  // proves capability matching -- not priority -- is what keeps the two apart.
  await prisma.executionPoolAssignment.create({ data: { id: "assign-exec-browser", poolId: "pool-exec-browser", organizationId: "exec-org", projectId: "exec-project", priority: 200 } });
  await prisma.executionPoolAssignment.create({ data: { id: "assign-exec-http", poolId: "pool-exec-http", organizationId: "exec-org", projectId: "exec-project", priority: 100 } });

  const browserRun = await create("browser-routing", { executionType: "browser" });
  assert.equal(browserRun.executionType, "browser");
  assert.equal((await prisma.testRun.findUnique({ where: { id: browserRun.id } })).poolId, "pool-exec-browser");

  const httpRun = await create("http-routing", { executionType: "functional" });
  assert.equal((await prisma.testRun.findUnique({ where: { id: httpRun.id } })).poolId, "pool-exec-http");

  await service.cancel(browserRun.id); await service.cancel(httpRun.id);
});

test("BROWSER defaults to the browser-ui engine", { skip: !enabled }, async () => {
  const run = await create("browser-engine", { executionType: "browser" });
  assert.equal((await prisma.testRun.findUnique({ where: { id: run.id } })).engineId, "browser-ui");
  await service.cancel(run.id);
});
