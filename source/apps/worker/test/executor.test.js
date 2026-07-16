import test from "node:test";
import assert from "node:assert/strict";
import { validateTestDefinition } from "@aqp/test-schema";
import { executeTest } from "../src/executor.js";
import { destroyResolvedSecrets, redactResolvedSecrets, resolveRuntimeSecrets, secretEnvironmentKey } from "../src/secret-runtime.js";

test("rejects a test without steps", () => {
  const result = validateTestDefinition({ name: "Invalid", steps: [] });
  assert.equal(result.valid, false);
});

test("emits execution progress after each completed step", async () => {
  const progress = [];
  const result = await executeTest({ id: "t", name: "Progress", steps: [{ id: "one", request: { method: "GET", url: "https://example.test" }, assertions: [] }] }, {}, { fetchImpl: async () => ({ status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => ({ ok: true }) }), onProgress: async (event) => progress.push(event) });
  assert.equal(result.status, "passed"); assert.deepEqual(progress, [{ progress: 100, stepId: "one", status: "passed" }]);
});

test("worker resolves scoped references in memory, redacts echoes, and destroys tracked values", () => {
  const reference = "secret://organization/o/project/p/token"; const resolved = [];
  const value = resolveRuntimeSecrets({ auth: { secretRef: reference } }, { environment: { [secretEnvironmentKey(reference)]: "worker-only-secret" }, resolved });
  assert.equal(value.auth, "worker-only-secret");
  assert.equal(redactResolvedSecrets({ echoed: "worker-only-secret" }, resolved).echoed, "[REDACTED]");
  destroyResolvedSecrets(resolved); assert.deepEqual(resolved, [""]);
});
