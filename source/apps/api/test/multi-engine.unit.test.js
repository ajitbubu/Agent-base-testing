import test from "node:test";
import assert from "node:assert/strict";
import { breakingChanges, diffGraphqlSchema, evaluateQualityRules, validateReadOnlyQuery } from "../src/multi-engine.js";
import { effectivePermissions, Permissions } from "../src/authorization.js";
import { migrateTestDefinition, validatePluginManifest, validateTestDefinition } from "@aqp/test-schema";

test("test definition v1 migrates to explicit v2 step types without mutation", () => {
  const legacy = { name: "legacy", steps: [{ id: "one", request: { method: "GET", url: "https://example.test" } }] };
  const migrated = migrateTestDefinition(legacy); assert.equal(migrated.schemaVersion, "aqp-test/v2"); assert.equal(migrated.steps[0].type, "http"); assert.equal(legacy.steps[0].type, undefined); assert.equal(validateTestDefinition(migrated).valid, true);
});

test("mixed workflows enforce bounded wait and loop controls", () => {
  const invalid = validateTestDefinition({ name: "mixed", steps: [{ id: "wait", type: "wait", durationMs: 30001 }, { id: "loop", type: "loop", maxIterations: 101 }] });
  assert.equal(invalid.valid, false); assert.match(invalid.errors.join(" "), /30000/); assert.match(invalid.errors.join(" "), /100/);
});

test("API read-only query policy rejects bypass techniques", () => {
  assert.equal(validateReadOnlyQuery("SELECT * FROM public.events WHERE id = $1").valid, true);
  for (const query of ["UPDATE events SET ok=true", "SELECT 1; DELETE FROM x", "SELECT * FROM pg_catalog.pg_user", "SELECT 1 /* hidden */"]) assert.equal(validateReadOnlyQuery(query).valid, false);
});

test("OpenAPI and GraphQL diffs report breaking removals deterministically", () => {
  const changes = breakingChanges({ paths: { "/v1": { get: { responses: { 200: {} } } } } }, { paths: {} }); assert.equal(changes[0].type, "PATH_REMOVED"); assert.ok(changes[0].fingerprint);
  assert.deepEqual(diffGraphqlSchema("type Query { ok: Boolean } type User { id: ID }", "type Query { ok: Boolean }"), [{ type: "TYPE_REMOVED", name: "User", breaking: true }]);
});

test("quality gates produce passed, warned, and failed outcomes", () => {
  const results = evaluateQualityRules([{ key: "pass", path: "a", operator: "gte", value: 1 }, { key: "warn", path: "b", operator: "lte", value: 0, advisory: true }, { key: "fail", path: "c", operator: "equals", value: true }], { a: 1, b: 2, c: false });
  assert.deepEqual(results.map((item) => item.status), ["PASSED", "WARNED", "FAILED"]);
});

test("plugin manifest requires digest, signature, scan, and forbids platform DB access", () => {
  const base = { id: "plugin", version: "1", imageDigest: `sha256:${"a".repeat(64)}`, signature: "sig", vulnerabilityScanStatus: "PASSED", permissions: [] };
  assert.equal(validatePluginManifest(base, { production: true }).valid, true);
  assert.equal(validatePluginManifest({ ...base, permissions: ["platform_database"] }, { production: true }).valid, false);
  assert.equal(validatePluginManifest({ ...base, imageDigest: "latest" }, { production: true }).valid, false);
  assert.equal(validatePluginManifest({ ...base, permissions: ["secret_value_read"] }, { production: true }).valid, false);
  assert.equal(validatePluginManifest({ ...base, capabilities: Array.from({ length: 33 }, (_, index) => `cap-${index}`) }, { production: true }).valid, false);
  assert.equal(validatePluginManifest({ ...base, secretReferences: ["plaintext-password"] }, { production: true }).valid, false);
});

test("test-definition parser fuzz inputs fail safely without code execution", () => {
  const corpus = [null, true, 1, "x", [], {}, { name: "x", steps: [null] }, { name: "x", steps: [{ id: "x", type: "loop", maxIterations: -1 }] }, { name: "x", steps: [{ id: "x", type: "plugin", configuration: { __proto__: { polluted: true } } }] }];
  for (const input of corpus) assert.doesNotThrow(() => validateTestDefinition(input)); assert.equal({}.polluted, undefined);
});

test("RBAC applies least privilege across engines and quality gates", () => {
  const engineer = effectivePermissions({ kind: "user", organizationRole: null, projectRoles: [{ projectId: "p", role: "TEST_ENGINEER" }] }, "p");
  assert.equal(engineer.has(Permissions.SECURITY_SCAN), true); assert.equal(engineer.has(Permissions.ENGINE_APPROVE), false); assert.equal(engineer.has(Permissions.SECURITY_RISK_ACCEPT), false);
  const service = effectivePermissions({ kind: "service", organizationRole: null, projectRoles: [] }, "p"); assert.equal(service.has(Permissions.QUALITY_GATE_EVALUATE), true); assert.equal(service.has(Permissions.QUALITY_GATE_MANAGE), false);
});
