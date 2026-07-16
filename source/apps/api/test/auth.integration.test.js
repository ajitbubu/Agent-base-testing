import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { InMemoryExecutionQueue } from "../src/queue.js";

const projects = [{ id: "project-a", organizationId: "org-a", name: "A", createdAt: new Date() }];
const users = {
  owner: { id: "owner", memberships: [{ role: "OWNER" }], projectRoles: [] },
  viewer: { id: "viewer", memberships: [{ role: null }], projectRoles: [{ projectId: "project-a", role: "VIEWER" }] },
  outsider: { id: "outsider", memberships: [{ role: "OWNER" }], projectRoles: [] },
  platform: { id: "platform", memberships: [{ role: "VIEWER" }], projectRoles: [] },
  support: { id: "support", memberships: [{ role: "VIEWER" }], projectRoles: [] },
  commander1: { id: "commander-1", memberships: [{ role: "VIEWER" }], projectRoles: [] },
  commander2: { id: "commander-2", memberships: [{ role: "VIEWER" }], projectRoles: [] },
  beneficiary: { id: "beneficiary", memberships: [{ role: "VIEWER" }], projectRoles: [] },
  release: { id: "release-manager", memberships: [{ role: "VIEWER" }], projectRoles: [] }
};
const serviceTokens = new Map();
const secrets = [{ id: "secret-a", organizationId: "org-a", projectId: "project-a", name: "Reference", referenceUri: "secret://organization/org-a/project/project-a/token", status: "ACTIVE", allowedServiceAccounts: [], dependencies: [], metadata: {} }];
const platformRoles = {
  platform: [{ role: "PLATFORM_ADMIN" }], support: [{ role: "SUPPORT_ENGINEER" }],
  "commander-1": [{ role: "INCIDENT_COMMANDER" }], "commander-2": [{ role: "INCIDENT_COMMANDER" }],
  beneficiary: [{ role: "SUPPORT_ENGINEER" }], "release-manager": [{ role: "RELEASE_MANAGER" }]
};
const supportRequests = new Map(); const supportSessions = new Map(); const breakGlassSessions = new Map(); const releases = new Map();
let sequence = 0;
const client = {
  user: { findUnique: async ({ where }) => users[where.issuer_subject.subject] },
  platformRoleAssignment: {
    findMany: async ({ where }) => platformRoles[where.userId] || [],
    findFirst: async ({ where }) => (platformRoles[where.userId] || [])[0] || null
  },
  project: {
    findMany: async ({ where }) => projects.filter((p) => p.organizationId === where.organizationId && (!where.id || where.id.in.includes(p.id))),
    findFirst: async ({ where }) => projects.find((p) => p.id === where.id && p.organizationId === where.organizationId) || null
  },
  serviceAccountToken: {
    findUnique: async ({ where }) => serviceTokens.get(where.tokenHash) || null,
    update: async () => ({})
  },
  secretReference: {
    findMany: async ({ where }) => secrets.filter((item) => item.organizationId === where.organizationId),
    findFirst: async ({ where }) => secrets.find((item) => item.id === where.id && item.organizationId === where.organizationId) || null
  },
  evidenceBundle: { findFirst: async ({ where }) => where.id === "bundle-a" && where.organizationId === "org-a" ? { id: "bundle-a", organizationId: "org-a", projectId: "project-a", runId: "run-a" } : null },
  subscriptionPlan: { findMany: async () => [{ id: "enterprise", key: "enterprise", name: "Enterprise" }] },
  invoice: { findFirst: async ({ where }) => where.id === "invoice-a" && where.organizationId === "org-a" ? { id: "invoice-a", organizationId: "org-a" } : null },
  invoiceItem: { findMany: async () => [] },
  supportAccessRequest: {
    create: async ({ data }) => { const item = { ...data, id: data.id || `support-${++sequence}`, status: "PENDING_CUSTOMER" }; supportRequests.set(item.id, item); return item; },
    findUnique: async ({ where }) => supportRequests.get(where.id) || null,
    findFirst: async ({ where }) => { const item = supportRequests.get(where.id); return item?.organizationId === where.organizationId ? item : null; },
    update: async ({ where, data }) => { const item = { ...supportRequests.get(where.id), ...data }; supportRequests.set(item.id, item); return item; },
    findMany: async ({ where }) => [...supportRequests.values()].filter((item) => item.organizationId === where.organizationId)
  },
  supportSession: {
    findFirst: async ({ where }) => [...supportSessions.values()].find((item) => item.requestId === where.requestId && item.supportUserId === where.supportUserId && !item.terminatedAt) || null,
    findUnique: async ({ where }) => supportSessions.get(where.id) || null,
    create: async ({ data }) => { supportSessions.set(data.id, data); return data; },
    update: async ({ where, data }) => { const item = { ...supportSessions.get(where.id), ...data }; supportSessions.set(item.id, item); return item; }
  },
  incident: { findUnique: async ({ where }) => where.id === "incident-open" ? { id: "incident-open", status: "OPEN" } : null },
  breakGlassSession: {
    findFirst: async () => null,
    findUnique: async ({ where }) => breakGlassSessions.get(where.id) || null,
    create: async ({ data }) => { breakGlassSessions.set(data.id, data); return data; },
    update: async ({ where, data }) => { const item = { ...breakGlassSessions.get(where.id), ...data }; breakGlassSessions.set(item.id, item); return item; }
  },
  releaseVersion: {
    findMany: async () => [...releases.values()],
    findUnique: async ({ where }) => releases.get(where.id) || null,
    create: async ({ data }) => { releases.set(data.id, { ...data, status: "DRAFT" }); return releases.get(data.id); },
    update: async ({ where, data }) => { const item = { ...releases.get(where.id), ...data }; releases.set(item.id, item); return item; }
  },
  releaseRollout: { create: async ({ data }) => data, updateMany: async () => ({ count: 1 }) },
  errorBudget: { findMany: async () => [] }
};
const identityProvider = { verify: async (token) => ({ iss: "test", sub: token, org_id: token === "outsider" ? "org-b" : ["platform", "support", "commander1", "commander2", "beneficiary", "release"].includes(token) ? "platform-org" : "org-a", exp: 9999999999 }) };
let server; let base;

before(async () => {
  server = createApp({ client, identityProvider, executionQueue: new InMemoryExecutionQueue() }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((resolve) => server.close(resolve)));
const request = (path, token, options = {}) => fetch(`${base}${path}`, { ...options, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), "Content-Type": "application/json" } });

test("unauthenticated requests are rejected", async () => assert.equal((await request("/api/projects")).status, 401));
test("valid tenant members can access permitted resources", async () => assert.equal((await request("/api/projects", "owner")).status, 200));
test("insufficient project permissions are rejected", async () => {
  const response = await request("/api/projects/project-a/api-definitions", "viewer", { method: "POST", body: JSON.stringify({ openapi: "3.1.0", info: { title: "A", version: "1" }, paths: {} }) });
  assert.equal(response.status, 403);
});
test("cross-tenant identities receive a non-enumerating 404", async () => assert.equal((await request("/api/projects/project-a", "outsider")).status, 404));
test("revoked service tokens are rejected", async () => {
  const token = "aqp_sa_revoked"; const { hashServiceToken } = await import("../src/auth.js");
  serviceTokens.set(hashServiceToken(token), { id: "t", revokedAt: new Date(), expiresAt: new Date(Date.now() + 10000), serviceAccount: { id: "s", organizationId: "org-a", projectId: "project-a" } });
  assert.equal((await request("/api/projects", token)).status, 401);
});
test("expired service tokens are rejected", async () => {
  const token = "aqp_sa_expired"; const { hashServiceToken } = await import("../src/auth.js");
  serviceTokens.set(hashServiceToken(token), { id: "t2", revokedAt: null, expiresAt: new Date(Date.now() - 10000), serviceAccount: { id: "s", organizationId: "org-a", projectId: "project-a" } });
  assert.equal((await request("/api/projects", token)).status, 401);
});
test("secret inventory is project scoped and viewers cannot modify metadata", async () => {
  assert.equal((await request("/api/secrets?projectId=project-a", "viewer")).status, 200);
  assert.equal((await request("/api/secrets/secret-a", "viewer", { method: "PATCH", body: JSON.stringify({ name: "changed" }) })).status, 403);
});
test("cross-tenant secret identifiers are hidden", async () => assert.equal((await request("/api/secrets/secret-a", "outsider")).status, 404));
test("viewer cannot download evidence or create legal holds", async () => {
  assert.equal((await request("/api/evidence/bundle-a/download", "viewer")).status, 403);
  assert.equal((await request("/api/legal-holds", "viewer", { method: "POST", body: JSON.stringify({}) })).status, 403);
});
test("viewer cannot change AI provider configuration", async () => {
  const response = await request("/api/ai/providers", "viewer", { method: "POST", body: JSON.stringify({ name: "Bypass", type: "OPENAI", apiKey: "must-not-work" }) });
  assert.equal(response.status, 403);
});

test("tenant ownership never implies platform administration", async () => {
  assert.equal((await request("/api/admin/subscription-plans", "owner")).status, 403);
  assert.equal((await request("/api/admin/subscription-plans", "platform")).status, 200);
});

test("cross-tenant invoices are hidden with 404", async () => {
  assert.equal((await request("/api/subscription/invoices/invoice-a", "outsider")).status, 404);
  assert.equal((await request("/api/subscription/invoices/invoice-a", "owner")).status, 200);
});

test("support access requires customer approval before platform approval and remains customer-revocable", async () => {
  const created = await request("/api/support-access/requests", "owner", { method: "POST", body: JSON.stringify({ ticketReference: "SUP-1", reason: "diagnosis", requestedScopes: ["logs:read"], durationMinutes: 10 }) });
  assert.equal(created.status, 201); const supportRequest = await created.json();
  assert.equal((await request(`/api/support-access/requests/${supportRequest.id}/approve`, "support", { method: "POST", body: "{}" })).status, 400);
  assert.equal((await request(`/api/support-access/requests/${supportRequest.id}/approve`, "owner", { method: "POST", body: "{}" })).status, 200);
  assert.equal((await request(`/api/support-access/requests/${supportRequest.id}/approve`, "support", { method: "POST", body: "{}" })).status, 200);
  const started = await request(`/api/support-access/requests/${supportRequest.id}/sessions`, "support", { method: "POST", body: JSON.stringify({ ticket: "SUP-1" }) });
  assert.equal(started.status, 201); const session = await started.json();
  assert.equal((await request(`/api/support-access/sessions/${session.id}/terminate`, "owner", { method: "POST", body: JSON.stringify({ reason: "customer revoked" }) })).status, 200);
});

test("break-glass activation requires two authenticated independent incident commanders", async () => {
  const created = await request("/api/admin/break-glass", "commander1", { method: "POST", body: JSON.stringify({ mfaVerified: true, incidentId: "incident-open", reason: "production outage", userId: "beneficiary", scopes: ["tenant:logs:read"] }) });
  assert.equal(created.status, 201); const pending = await created.json(); assert.equal(pending.status, "PENDING_APPROVAL");
  assert.equal((await request(`/api/admin/break-glass/${pending.id}/approve`, "commander1", { method: "POST", body: JSON.stringify({ mfaVerified: true }) })).status, 400);
  const approved = await request(`/api/admin/break-glass/${pending.id}/approve`, "commander2", { method: "POST", body: JSON.stringify({ mfaVerified: true, durationMinutes: 10 }) });
  assert.equal(approved.status, 200); assert.equal((await approved.json()).status, "ACTIVE");
});

test("release API denies skipped stages and applies authenticated rollout transitions", async () => {
  const created = await request("/api/admin/releases", "release", { method: "POST", body: JSON.stringify({ version: "8.0.1-test", databaseCompatibility: ">=8", apiCompatibility: "v1", releaseNotes: "test" }) });
  assert.equal(created.status, 201); const releaseVersion = await created.json();
  assert.equal((await request(`/api/admin/releases/${releaseVersion.id}/rollouts`, "release", { method: "POST", body: JSON.stringify({ stage: "CANARY", percentage: 5 }) })).status, 400);
  assert.equal((await request(`/api/admin/releases/${releaseVersion.id}/transition`, "release", { method: "POST", body: JSON.stringify({ status: "CANDIDATE" }) })).status, 200);
  assert.equal((await request(`/api/admin/releases/${releaseVersion.id}/rollouts`, "release", { method: "POST", body: JSON.stringify({ stage: "CANARY", percentage: 5 }) })).status, 202);
});
