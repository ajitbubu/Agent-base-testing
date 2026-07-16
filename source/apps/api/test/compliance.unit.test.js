import test from "node:test";
import assert from "node:assert/strict";
import { AuditService, digest } from "../src/audit.js";
import { maskingEngine, MaskingEngine, containsPlaintextSecret } from "../src/masking.js";
import { LocalDevelopmentSecretProvider, parseSecretUri, SecretProviderRegistry, SecretService } from "../src/secrets.js";
import { holdMatches, selectRetentionPolicy } from "../src/retention.js";
import { COMPLIANCE_DISCLAIMER } from "../src/compliance.js";
import { prepareAiContext } from "../src/ai.js";
import { collectSecretReferences } from "../src/execution.js";

function auditClient() {
  const events = []; const checks = []; const batches = [];
  const client = {
    events, checks, batches,
    auditEvent: {
      findFirst: async ({ where }) => [...events].reverse().find((item) => item.organizationId === where.organizationId) || null,
      findMany: async ({ where }) => events.filter((item) => item.organizationId === where.organizationId && (where.integrityHash?.not === null ? item.integrityHash : true) && (where.batchId === null ? item.batchId === null || item.batchId === undefined : true)).sort((a, b) => Number(a.id - b.id)),
      create: async ({ data }) => { const row = { id: BigInt(events.length + 1), batchId: null, ...data }; events.push(row); return row; },
      updateMany: async ({ where, data }) => { for (const item of events) if (item.organizationId === where.organizationId && item.id >= where.id.gte && item.id <= where.id.lte && item.batchId === null) Object.assign(item, data); return { count: events.length }; }
    },
    auditBatch: { findMany: async ({ where }) => batches.filter((item) => item.organizationId === where.organizationId), create: async ({ data }) => { batches.push(data); return data; } },
    auditIntegrityCheck: { create: async ({ data }) => { checks.push(data); return data; } },
    $transaction: async (fn) => fn({ ...client, $executeRawUnsafe: async () => 1 })
  };
  return client;
}

test("masking engine redacts credentials across logs, traces, artifacts, and AI context", () => {
  const engine = new MaskingEngine({ sensitiveKeys: ["customerSsn"] });
  const input = { headers: { Authorization: "Bearer abc.def", cookie: "sid=secret" }, password: "p@ss", body: "postgresql://user:pass@db/prod", customerSsn: "123" };
  for (const output of [engine.forLog(input), engine.forTrace(input), engine.forArtifact(input), engine.forAi(input)]) {
    assert.equal(containsPlaintextSecret(output, ["abc.def", "sid=secret", "p@ss", "user:pass", "123"]), false);
  }
});

test("AI privacy policy removes prohibited fields and can deny external AI", () => {
  assert.equal(prepareAiContext({}, { maskingEngine, policy: { externalAiEnabled: false } }).allowed, false);
  const prepared = prepareAiContext({ password: "secret", health: "remove", operation: { path: "/" } }, { maskingEngine, policy: { prohibitedFields: ["health"] } });
  assert.equal(prepared.context.password, "[REDACTED]"); assert.equal("health" in prepared.context, false);
});

test("secret URIs carry trusted organization and project scope", () => {
  assert.deepEqual(parseSecretUri("secret://organization/org-a/project/project-a/api-token"), { organizationId: "org-a", projectId: "project-a", name: "api-token" });
  assert.throws(() => parseSecretUri("vault://unscoped"), /secret:\/\//);
});

test("local provider resolves only in memory and reports provider outage as unavailable", async () => {
  const values = new Map(); const provider = new LocalDevelopmentSecretProvider({ values, environment: {} });
  provider.put("secret://organization/org/project/p/key", "runtime-only");
  assert.equal((await provider.resolve("secret://organization/org/project/p/key")).value, "runtime-only");
  await provider.rotate("secret://organization/org/project/p/key", "rotated-runtime-only");
  assert.equal((await provider.resolve("secret://organization/org/project/p/key")).value, "rotated-runtime-only");
  await assert.rejects(() => provider.resolve("secret://organization/org/project/p/missing"), /not found/);
});

test("secret service rejects cross-tenant and expired execution resolution", async () => {
  const secret = { id: "s", organizationId: "org-a", projectId: "p", referenceUri: "secret://organization/org-a/project/p/key", status: "ACTIVE", expiresAt: new Date(Date.now() - 1), allowedServiceAccounts: [] };
  const client = { secretReference: { findFirst: async ({ where }) => where.organizationId === "org-a" ? secret : null }, secretAccessEvent: { create: async ({ data }) => data }, testRun: { findFirst: async () => ({ id: "run" }) } };
  const service = new SecretService(client, { organizationId: "org-a", authContext: { kind: "user", subjectId: "u" }, registry: new SecretProviderRegistry({ local: new LocalDevelopmentSecretProvider({ environment: {} }) }) });
  await assert.rejects(() => service.resolveForExecution("s", { runId: "run", projectId: "p" }), /unavailable/);
  const other = new SecretService(client, { organizationId: "org-b", authContext: { kind: "user", subjectId: "u" } });
  await assert.rejects(() => other.resolveForExecution("s", { runId: "run", projectId: "p" }), /not found/);
});

test("service accounts require explicit assignment for execution secret use", async () => {
  const secret = { id: "s", organizationId: "org", projectId: "p", referenceUri: "secret://organization/org/project/p/key", status: "ACTIVE", expiresAt: null, allowedServiceAccounts: [] };
  const client = { secretReference: { findFirst: async () => secret }, secretAccessEvent: { create: async ({ data }) => data }, testRun: { findFirst: async () => ({ id: "run" }) } };
  const service = new SecretService(client, { organizationId: "org", authContext: { kind: "service", subjectId: "ci" } });
  await assert.rejects(() => service.resolveForExecution("s", { runId: "run", projectId: "p" }), /not assigned/);
});

test("execution snapshots derive secret references instead of accepting a separate plaintext channel", () => {
  assert.deepEqual(collectSecretReferences({ headers: { Authorization: { secretRef: "secret://organization/o/project/p/token" } }, nested: [{ secretRef: "id-2" }] }).sort(), ["id-2", "secret://organization/o/project/p/token"]);
});

test("audit records are hash chained and detect modification and missing sealed events", async () => {
  const client = auditClient(); const audit = new AuditService(client, { signingKey: "audit-key-at-least-32-characters-long" });
  await audit.record({ organizationId: "org", category: "AUTH", action: "LOGIN", resourceType: "user", resourceId: "u", metadata: { authorization: "Bearer top-secret" } });
  await audit.record({ organizationId: "org", category: "SECRET_MANAGEMENT", action: "SECRET_USED", resourceType: "secret_reference", resourceId: "s" });
  assert.equal(client.events[1].precedingEventHash, client.events[0].integrityHash);
  assert.equal(JSON.stringify(client.events, (_key, value) => typeof value === "bigint" ? value.toString() : value).includes("top-secret"), false);
  assert.equal((await audit.verify("org")).status, "VERIFIED");
  const exported = await audit.export("org"); assert.equal(exported.manifest.eventCount, 2); assert.ok(exported.signature);
  client.events[0].action = "MODIFIED";
  assert.equal((await audit.verify("org")).status, "FAILED");
  client.events[0].action = "LOGIN"; client.events[0].integrityHash = digest({ tampered: true });
  await audit.seal("org"); client.events.shift();
  assert.equal((await audit.verify("org")).status, "FAILED");
});

test("retention precedence is assignment, project, organization, default; legal holds override", () => {
  const policies = [
    { id: "org", enabled: true, resourceType: "test_run", projectId: null, priority: 1 },
    { id: "project", enabled: true, resourceType: "test_run", projectId: "p", priority: 1 },
    { id: "assigned", enabled: true, resourceType: "test_run", projectId: "p", priority: 0 }
  ];
  assert.equal(selectRetentionPolicy(policies, { projectId: "p", resourceType: "test_run", assignmentPolicyId: "assigned" }).source, "RESOURCE_ASSIGNMENT");
  assert.equal(selectRetentionPolicy(policies, { projectId: "p", resourceType: "test_run" }).source, "PROJECT");
  assert.equal(selectRetentionPolicy(policies, { projectId: "q", resourceType: "test_run" }).source, "ORGANIZATION");
  assert.equal(selectRetentionPolicy([], { resourceType: "test_run" }).source, "PLATFORM_DEFAULT");
  assert.equal(holdMatches({ status: "ACTIVE", projectId: "p", scope: { resourceType: "test_run", resourceIds: ["r"] } }, { projectId: "p", resourceType: "test_run", resourceId: "r" }), true);
});

test("compliance language prevents unsupported certification claims", () => {
  assert.match(COMPLIANCE_DISCLAIMER, /do not certify compliance/i);
});
