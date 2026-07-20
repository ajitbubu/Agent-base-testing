import test from "node:test";
import assert from "node:assert/strict";
import { engineRegistry, resolveExecutionEngine, validateReadOnlySql, compareOpenApiDocuments } from "../src/engines.js";

test("registry exposes all built-in engine capabilities and resolves versions", () => {
  assert.deepEqual(engineRegistry.list().map((item) => item.id).sort(), ["browser-ui", "contract", "database", "graphql", "messaging", "performance", "rest-functional", "security"]);
  assert.equal(resolveExecutionEngine("FUNCTIONAL").manifest.id, "rest-functional");
  assert.throws(() => engineRegistry.resolve("missing"), /No compatible engine/);
});

test("all engines emit the normalized result envelope", async () => {
  const engine = resolveExecutionEngine("graphql");
  const raw = await engine.execute({ definition: { endpoint: "https://example.test/graphql", query: "query { ok }" }, fetchImpl: async () => new Response(JSON.stringify({ data: { ok: true } }), { status: 200, headers: { "content-type": "application/json" } }) });
  const result = engine.normalize(raw, { executionId: "run-1", protocol: "graphql" });
  assert.equal(result.schemaVersion, "aqp-result/v1"); assert.deepEqual(result.engine, { id: "graphql", version: "1.0.0" }); assert.equal(result.status, "passed");
});

test("database engine rejects mutating, commented, multi-statement, delayed, and system-schema SQL", () => {
  for (const query of ["DELETE FROM users", "SELECT 1; SELECT 2", "SELECT * FROM x -- bypass", "SELECT pg_sleep(10)", "SELECT * FROM information_schema.tables"]) assert.equal(validateReadOnlySql(query).valid, false, query);
  assert.equal(validateReadOnlySql("SELECT id FROM public.orders WHERE id = $1").valid, true);
});

test("contract engine detects removed operations and required parameter additions", () => {
  const before = { paths: { "/pets": { get: { parameters: [], responses: { 200: {} } } } } };
  const after = { paths: { "/pets": { get: { parameters: [{ in: "query", name: "region", required: true }], responses: {} } } } };
  const findings = compareOpenApiDocuments(before, after);
  assert.deepEqual(findings.map((item) => item.type).sort(), ["REQUIRED_PARAMETER_ADDED", "RESPONSE_REMOVED"]);
});

test("security and performance policies fail closed and enforce hard caps", () => {
  const security = resolveExecutionEngine("security"); const performance = resolveExecutionEngine("performance");
  assert.equal(security.validate({}, {}).valid, false); assert.equal(security.validate({}, { authorizedTarget: "https://example.test", environment: "production" }).valid, false);
  assert.equal(performance.validate({}, { authorizedTarget: "https://example.test", environment: "test", virtualUsers: 51 }).valid, false);
  assert.equal(performance.validate({}, { authorizedTarget: "https://example.test", environment: "test", virtualUsers: 5, durationMs: 500 }).valid, true);
});

test("messaging adapter bounds consumption and does not require plaintext credentials", async () => {
  let received; const engine = resolveExecutionEngine("messaging");
  const raw = await engine.execute({ definition: { protocol: "kafka", connectionId: "stored-connection", destination: "orders", maxMessages: 1000, timeoutMs: 90000 }, adapters: { kafka: { execute: async (input) => { received = input; return { status: "passed", summary: { messages: 1 } }; } } } });
  assert.equal(raw.status, "passed"); assert.equal(received.maxMessages, 100); assert.equal(received.timeoutMs, 30000);
});

test("compatible contracts pass and passive scans normalize OWASP findings", async () => {
  assert.deepEqual(compareOpenApiDocuments({ paths: { "/pets": { get: { responses: { 200: {} } } } } }, { paths: { "/pets": { get: { responses: { 200: {}, 201: {} } } } } }), []);
  const security = resolveExecutionEngine("security"); const raw = await security.execute({ definition: {}, configuration: { authorizedTarget: "https://example.test", environment: "staging" }, fetchImpl: async () => new Response("ok", { status: 200 }) });
  assert.equal(raw.findings.length, 3); assert.equal(raw.findings.every((finding) => finding.owaspReferences.includes("API8:2023")), true); assert.equal(security.validate({}, { authorizedTarget: "https://example.test", environment: "staging", destructiveChecks: true }).valid, false);
});

test("performance smoke stops at hard request caps and evaluates thresholds", async () => {
  const engine = resolveExecutionEngine("performance"); let calls = 0; const raw = await engine.execute({ configuration: { authorizedTarget: "https://example.test", environment: "test", durationMs: 10000, maxRequests: 2, thresholds: [{ metric: "errorRate", value: 0 }] }, fetchImpl: async () => { calls += 1; return new Response("failure", { status: 500 }); } });
  assert.equal(calls, 2); assert.equal(raw.status, "failed"); assert.equal(raw.summary.requestCount, 2); assert.equal(raw.summary.errorRate, 1);
});

test("GraphQL depth, complexity, field authorization, and messaging destinations fail closed", () => {
  const graphql = resolveExecutionEngine("graphql"); const base = { endpoint: "https://example.test/graphql", query: "query { viewer { secret } }" };
  assert.equal(graphql.validate(base, { maxDepth: 1 }).valid, false); assert.equal(graphql.validate(base, { deniedFields: ["secret"] }).valid, false);
  const messaging = resolveExecutionEngine("messaging"); assert.equal(messaging.validate({ protocol: "kafka", connectionId: "stored", destination: "admin", allowedDestinations: ["orders"] }).valid, false);
});
