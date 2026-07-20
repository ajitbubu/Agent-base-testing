import test from "node:test";
import assert from "node:assert/strict";
import { ControlPlaneService } from "../src/services.js";
import { ExecutionService } from "../src/execution.js";

// Roadmap E2 — project-scoped global variables + data parameterization.

const OWNER = { kind: "user", subjectId: "u1", organizationId: "org-demo", projectRoles: [{ projectId: "project-demo", role: "OWNER" }] };
const VIEWER = { kind: "user", subjectId: "u2", organizationId: "org-demo", projectRoles: [{ projectId: "project-demo", role: "VIEWER" }] };

function serviceWith({ auth = OWNER, stored = {} } = {}) {
  const state = { globalVariables: stored };
  const repository = { getProject: async (id) => (id === "project-demo" ? { id, organizationId: "org-demo" } : null) };
  const client = {
    project: {
      findFirst: async () => ({ globalVariables: state.globalVariables }),
      update: async ({ data }) => { state.globalVariables = data.globalVariables; return { globalVariables: state.globalVariables }; }
    }
  };
  return { service: new ControlPlaneService(repository, { authContext: auth, client }), state };
}

test("setProjectVariables stores non-sensitive vars and { secretRef } values", async () => {
  const { service } = serviceWith();
  const saved = await service.setProjectVariables("project-demo", { baseUrl: "https://api.test", apiKey: { secretRef: "secret://org/org-demo/key" } });
  assert.equal(saved.baseUrl, "https://api.test");
  assert.deepEqual(saved.apiKey, { secretRef: "secret://org/org-demo/key" });
});

test("setProjectVariables rejects a plaintext value for a sensitive key", async () => {
  const { service } = serviceWith();
  await assert.rejects(() => service.setProjectVariables("project-demo", { token: "plaintext-token" }), /must use \{ secretRef \}/);
});

test("setProjectVariables rejects a non-object payload", async () => {
  const { service } = serviceWith();
  await assert.rejects(() => service.setProjectVariables("project-demo", ["not", "an", "object"]), /must be an object/);
});

test("getProjectVariables is allowed for a runner (RUN_READ), returns stored globals", async () => {
  const { service } = serviceWith({ auth: VIEWER, stored: { baseUrl: "https://api.test" } });
  const vars = await service.getProjectVariables("project-demo");
  assert.equal(vars.baseUrl, "https://api.test");
});

test("setProjectVariables is denied to a viewer (needs PROJECT_ADMIN)", async () => {
  const { service } = serviceWith({ auth: VIEWER });
  await assert.rejects(() => service.setProjectVariables("project-demo", { baseUrl: "x" }), /./);
});

// ---- Data parameterization (createRunMatrix) --------------------------------

function matrixService() {
  const svc = new ExecutionService({ client: {}, repository: {}, queue: {}, authContext: OWNER });
  const calls = [];
  svc.createRun = async (input, key) => { calls.push({ input, key }); return { run: { id: key, variables: input.variables }, duplicate: false }; };
  return { svc, calls };
}

test("createRunMatrix fans out one run per row with row-merged variables + per-row keys", async () => {
  const { svc, calls } = matrixService();
  const result = await svc.createRunMatrix(
    { testId: "t1", variables: { env: "staging" } },
    [{ userId: 1 }, { userId: 2, env: "prod" }],
    "batch-key"
  );
  assert.equal(result.total, 2);
  assert.deepEqual(calls.map((c) => c.key), ["batch-key:row:0", "batch-key:row:1"]);
  // base variables merge under each row; the row wins on conflict (env)
  assert.deepEqual(calls[0].input.variables, { env: "staging", userId: 1 });
  assert.deepEqual(calls[1].input.variables, { env: "prod", userId: 2 });
});

test("createRunMatrix validates the dataset and idempotency key", async () => {
  const { svc } = matrixService();
  await assert.rejects(() => svc.createRunMatrix({ testId: "t1" }, [{}], undefined), /Idempotency-Key/);
  await assert.rejects(() => svc.createRunMatrix({ testId: "t1" }, [], "k"), /non-empty array/);
  await assert.rejects(() => svc.createRunMatrix({ testId: "t1" }, [null], "k"), /must be an object/);
  await assert.rejects(() => svc.createRunMatrix({ testId: "t1" }, Array.from({ length: 101 }, () => ({})), "k"), /limited to 100 rows/);
});
