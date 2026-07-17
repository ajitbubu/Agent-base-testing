import test from "node:test";
import assert from "node:assert/strict";
import { createDispatchHandler, createPlanHandler, agentServiceContext } from "../src/agent-handlers.js";

// Fake client: serviceAccount.findUnique + testRun.count with an optional status filter.
// `runs` is the current set of dispatched test runs for the agent run under test.
function fakeClient({ serviceAccount = { id: "agent-sa", organizationId: "org", projectId: "proj" }, runs = [] } = {}) {
  return {
    _runs: runs,
    serviceAccount: { async findUnique({ where }) { return serviceAccount && serviceAccount.id === where.id ? serviceAccount : null; } },
    testRun: {
      async count({ where }) {
        return runs.filter((r) => r.agentRunId === where.agentRunId && (!where.status?.in || where.status.in.includes(r.status))).length;
      },
    },
  };
}

// A fake ExecutionService.createRun that records dispatches into the shared `runs` array,
// so the handler's "count how many exist / how many active" queries see them.
function fakeService(runs, { onCreate } = {}) {
  return {
    createRun: async ({ testId, agentRunId }, idempotencyKey) => {
      if (onCreate) { const r = onCreate({ testId, agentRunId, idempotencyKey }); if (r) return r; }
      if (!runs.some((x) => x.idempotencyKey === idempotencyKey)) runs.push({ agentRunId, testId, idempotencyKey, status: "QUEUED" });
      return { run: { id: `run-${testId}` }, duplicate: false };
    },
  };
}

test("agentServiceContext is kind:service scoped to the SA's org/project (no TEST_WRITE role)", () => {
  const ctx = agentServiceContext({ id: "sa1", organizationId: "orgA", projectId: "projA" });
  assert.equal(ctx.kind, "service");
  assert.equal(ctx.serviceAccountId, "sa1");
  assert.equal(ctx.organizationId, "orgA");
  assert.equal(ctx.projectId, "projA");
  assert.deepEqual(ctx.projectRoles, []); // no elevated project role — CICD role only, which lacks TEST_WRITE
});

test("planner selects the project's versioned tests into plan.testIds and advances", async () => {
  let written = null;
  const client = {
    testCase: { async findMany({ where }) { assert.equal(where.projectId, "proj"); assert.deepEqual(where.versions, { some: {} }); return [{ id: "t1" }, { id: "t2" }]; } },
    agentRun: { async update({ where, data }) { written = { where, data }; } },
  };
  const handler = createPlanHandler({ client });
  const result = await handler({ id: "ar1", projectId: "proj", plan: null });
  assert.deepEqual(result, { ready: true });
  assert.deepEqual(written.data.plan.testIds, ["t1", "t2"]);
  assert.equal(written.data.plan.planner, "deterministic-suite-v1");
});

test("planner is idempotent — a run that already has a plan is not re-planned", async () => {
  let updated = false;
  const client = { testCase: { async findMany() { throw new Error("should not query"); } }, agentRun: { async update() { updated = true; } } };
  const handler = createPlanHandler({ client });
  const result = await handler({ id: "ar1", projectId: "proj", plan: { testIds: ["existing"] } });
  assert.deepEqual(result, { ready: true });
  assert.equal(updated, false);
});

test("empty plan advances immediately (nothing to dispatch)", async () => {
  const client = fakeClient();
  const handler = createDispatchHandler({ client, queue: {}, buildService: () => fakeService(client._runs) });
  const run = { id: "ar1", serviceAccountId: "agent-sa", plan: { testIds: [] } };
  assert.deepEqual(await handler(run), { ready: true });
});

test("dispatches every test with a stable per-(run,test) idempotency key, then parks", async () => {
  const client = fakeClient();
  const keys = [];
  const handler = createDispatchHandler({ client, queue: {}, buildService: () => fakeService(client._runs, { onCreate: ({ idempotencyKey }) => { keys.push(idempotencyKey); } }) });
  const run = { id: "ar1", serviceAccountId: "agent-sa", plan: { testIds: ["t1", "t2"] } };
  const result = await handler(run);
  assert.deepEqual(result, { ready: false }); // parked: runs are QUEUED (active)
  assert.deepEqual(keys, ["agent:ar1:t1", "agent:ar1:t2"]);
  assert.equal(client._runs.length, 2);
});

test("re-entry after a partial dispatch completes the remaining tests, idempotently", async () => {
  // t1 already dispatched (QUEUED); the handler must dispatch only t2, not re-create t1.
  const client = fakeClient({ runs: [{ agentRunId: "ar1", testId: "t1", idempotencyKey: "agent:ar1:t1", status: "QUEUED" }] });
  let creates = 0;
  const handler = createDispatchHandler({ client, queue: {}, buildService: () => fakeService(client._runs, { onCreate: () => { creates += 1; } }) });
  const run = { id: "ar1", serviceAccountId: "agent-sa", plan: { testIds: ["t1", "t2"] } };
  await handler(run);
  assert.equal(client._runs.length, 2); // t1 + t2
  assert.equal(creates, 2); // createRun called for both, but dedupe kept t1 single (idempotency)
  assert.equal(client._runs.filter((r) => r.testId === "t1").length, 1);
});

test("a 429 quota error parks (retry), never fails the run", async () => {
  const client = fakeClient();
  const handler = createDispatchHandler({
    client, queue: {},
    buildService: () => fakeService(client._runs, { onCreate: () => { const e = new Error("quota"); e.code = "EXECUTION_QUOTA_EXCEEDED"; throw e; } }),
  });
  const run = { id: "ar1", serviceAccountId: "agent-sa", plan: { testIds: ["t1"] } };
  const result = await handler(run); // must not throw
  assert.deepEqual(result, { ready: false });
});

test("a non-quota createRun error propagates (fails the run)", async () => {
  const client = fakeClient();
  const handler = createDispatchHandler({
    client, queue: {},
    buildService: () => fakeService(client._runs, { onCreate: () => { throw new Error("test definition invalid"); } }),
  });
  const run = { id: "ar1", serviceAccountId: "agent-sa", plan: { testIds: ["t1"] } };
  await assert.rejects(() => handler(run), /test definition invalid/);
});

test("advances (ready:true) once all dispatched runs are terminal", async () => {
  const client = fakeClient({ runs: [
    { agentRunId: "ar1", testId: "t1", idempotencyKey: "agent:ar1:t1", status: "PASSED" },
    { agentRunId: "ar1", testId: "t2", idempotencyKey: "agent:ar1:t2", status: "FAILED" },
  ] });
  const handler = createDispatchHandler({ client, queue: {}, buildService: () => fakeService(client._runs) });
  const run = { id: "ar1", serviceAccountId: "agent-sa", plan: { testIds: ["t1", "t2"] } };
  assert.deepEqual(await handler(run), { ready: true }); // no active runs left
});

test("a missing/revoked service account fails the run", async () => {
  const client = fakeClient({ serviceAccount: null });
  const handler = createDispatchHandler({ client, queue: {}, buildService: () => fakeService(client._runs) });
  const run = { id: "ar1", serviceAccountId: "gone", plan: { testIds: ["t1"] } };
  await assert.rejects(() => handler(run), /not found or revoked/);
});
