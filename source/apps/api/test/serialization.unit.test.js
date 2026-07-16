import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { InMemoryExecutionQueue } from "../src/queue.js";

// Regression: ISSUE-001 / ISSUE-002 — these routes handed Prisma rows holding
// BigInt columns straight to res.json(), which throws "Do not know how to
// serialize a BigInt" and answers 500. The governance page read that failure as
// absent data and rendered NOT_VERIFIED over a chain the database had recorded
// as VERIFIED, so the compliance dashboard raised a false integrity alarm.
// Found by /qa on 2026-07-16
// Report: .gstack/qa-reports/qa-report-localhost-2026-07-16.md

const users = {
  owner: { id: "owner", memberships: [{ role: "OWNER" }], projectRoles: [] },
  release: { id: "release-manager", memberships: [{ role: "VIEWER" }], projectRoles: [] }
};
const platformRoles = { "release-manager": [{ role: "RELEASE_MANAGER" }] };
const integrityCheck = { id: "check-1", organizationId: "org-a", status: "VERIFIED", firstEventId: 216n, lastEventId: 217n, failureEventId: null, eventsChecked: 2, details: { sealedBatches: 1 }, createdAt: new Date() };
const lifecyclePolicies = [{ id: "api-lifecycle-v1", apiVersion: "v1", status: "ACTIVE", usageCount: 42n, compatibilityWindowDays: 180, releasedAt: new Date(), deprecatedAt: null, sunsetAt: null, sdkVersions: {} }];

const client = {
  user: { findUnique: async ({ where }) => users[where.issuer_subject.subject] },
  platformRoleAssignment: {
    findMany: async ({ where }) => platformRoles[where.userId] || [],
    findFirst: async ({ where }) => (platformRoles[where.userId] || [])[0] || null
  },
  auditIntegrityCheck: { findFirst: async () => integrityCheck },
  apiLifecyclePolicy: { findMany: async () => lifecyclePolicies }
};
const identityProvider = { verify: async (token) => ({ iss: "test", sub: token, org_id: token === "release" ? "platform-org" : "org-a", exp: 9999999999 }) };

let server; let base;
before(async () => {
  server = createApp({ client, identityProvider, executionQueue: new InMemoryExecutionQueue() }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server?.close());

const request = (path, token) => fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } });

test("audit integrity reports the stored status instead of 500ing on BigInt event ids", async () => {
  const response = await request("/api/audit/integrity", "owner");
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.status, "VERIFIED");
  assert.equal(body.firstEventId, "216");
  assert.equal(body.lastEventId, "217");
});

test("audit integrity still reports NOT_VERIFIED when no check has ever run", async () => {
  const empty = { ...client, auditIntegrityCheck: { findFirst: async () => null } };
  const scoped = createApp({ client: empty, identityProvider, executionQueue: new InMemoryExecutionQueue() }).listen(0, "127.0.0.1");
  await new Promise((resolve) => scoped.once("listening", resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${scoped.address().port}/api/audit/integrity`, { headers: { Authorization: "Bearer owner" } });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "NOT_VERIFIED" });
  } finally { scoped.close(); }
});

test("api lifecycle policies serialize BigInt usage counts instead of 500ing", async () => {
  const response = await request("/api/admin/api-lifecycle", "release");
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body[0].usageCount, "42");
  assert.equal(body[0].apiVersion, "v1");
});
