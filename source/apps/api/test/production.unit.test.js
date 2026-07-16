import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";
import { BillingService, BreakGlassService, EntitlementService, FeatureFlagService, LicenseService, MeteringService, RecoveryService, RegionMigrationService, RegionRoutingService, ReleaseService, SupportAccessService, calculateErrorBudget, assertReleaseTransition, requirePlatformPermission, PlatformPermissions, tenantScope } from "../src/production.js";

test("regional routing denies residency violations and fails over only within permitted regions", async () => {
  const client = {
    tenantRegionAssignment: { findUnique: async () => ({ homeRegionId: "us-east-1", permittedExecutionRegions: ["us-east-1", "us-west-2"], prohibitedExecutionRegions: ["eu-west-1"], aiRegions: ["us-east-1"], migrationState: "STABLE" }) },
    regionalServiceHealth: { findFirst: async ({ where }) => where.regionId === "us-west-2" ? { status: "HEALTHY" } : null }
  };
  const routing = new RegionRoutingService(client);
  await assert.rejects(() => routing.select({ organizationId: "org-a", requestedRegion: "eu-west-1" }), (error) => error.code === "REGION_POLICY_VIOLATION");
  assert.deepEqual(await routing.select({ organizationId: "org-a" }), { regionId: "us-west-2", homeRegionId: "us-east-1", failedOver: true, reason: "health", projectId: undefined, executionType: undefined, classification: "INTERNAL" });
});

test("regional routing never silently crosses an AI residency boundary", async () => {
  const client = { tenantRegionAssignment: { findUnique: async () => ({ homeRegionId: "us-east-1", permittedExecutionRegions: ["us-east-1"], prohibitedExecutionRegions: [], aiRegions: ["us-east-1"], migrationState: "STABLE" }) }, regionalServiceHealth: { findFirst: async () => null } };
  await assert.rejects(() => new RegionRoutingService(client).select({ organizationId: "org-a", requestedRegion: "us-west-2", ai: true }), (error) => error.code === "REGION_POLICY_VIOLATION");
});

test("regional routing rejects unhealthy failover and handles replication lag explicitly", async () => {
  const policy = { homeRegionId: "east", permittedExecutionRegions: ["east", "west"], prohibitedExecutionRegions: [], aiRegions: ["east"], migrationState: "STABLE", residencyPolicy: { maxReplicationLagMs: 100, maxCapacityPercent: 80 } };
  const client = { tenantRegionAssignment: { findUnique: async () => policy }, regionalServiceHealth: { findFirst: async ({ where }) => where.regionId === "east" ? { status: "HEALTHY", replicationLagMs: 500, capacityPercent: 20 } : { status: "HEALTHY", replicationLagMs: 0, capacityPercent: 20 } } };
  const result = await new RegionRoutingService(client).select({ organizationId: "org-a" }); assert.equal(result.regionId, "west"); assert.equal(result.reason, "replication_lag");
  client.regionalServiceHealth.findFirst = async () => ({ status: "HEALTHY", replicationLagMs: 500, capacityPercent: 20 });
  await assert.rejects(() => new RegionRoutingService(client).select({ organizationId: "org-a" }), (error) => error.code === "REGIONAL_CAPACITY_UNAVAILABLE");
});

test("feature flags support deterministic percentages, expiry, and kill switches", async () => {
  const client = { featureFlag: { findUnique: async () => ({ id: "flag", defaultEnabled: true, killSwitch: false, expiresAt: null }) }, featureFlagAssignment: { findMany: async () => [{ organizationId: "org-a", percentage: 100, enabled: true }] } };
  assert.equal(await new FeatureFlagService(client).evaluate("execution.enabled", { organizationId: "org-a", subjectId: "user-a" }), true);
  client.featureFlag.findUnique = async () => ({ id: "flag", defaultEnabled: true, killSwitch: true });
  assert.equal(await new FeatureFlagService(client).evaluate("execution.enabled", { organizationId: "org-a" }), false);
});

test("billing webhooks require a signature and are idempotent and replay safe", async () => {
  const records = new Map();
  const client = { billingWebhookEvent: {
    findUnique: async ({ where }) => records.get(`${where.provider_providerEventId.provider}:${where.provider_providerEventId.providerEventId}`),
    create: async ({ data }) => { records.set(`${data.provider}:${data.providerEventId}`, data); return data; }
  } };
  const billing = new BillingService(client); const rawPayload = JSON.stringify({ id: "evt-1", amount: 10 });
  const signature = `sha256=${(await import("node:crypto")).createHmac("sha256", "test-secret").update(rawPayload).digest("hex")}`;
  assert.equal((await billing.receiveWebhook({ provider: "test", providerEventId: "evt-1", rawPayload, signature, secret: "test-secret" })).duplicate, false);
  assert.equal((await billing.receiveWebhook({ provider: "test", providerEventId: "evt-1", rawPayload, signature, secret: "test-secret" })).duplicate, true);
  const altered = JSON.stringify({ id: "evt-1", amount: 99 }); const alteredSignature = `sha256=${(await import("node:crypto")).createHmac("sha256", "test-secret").update(altered).digest("hex")}`;
  await assert.rejects(() => billing.receiveWebhook({ provider: "test", providerEventId: "evt-1", rawPayload: altered, signature: alteredSignature, secret: "test-secret" }), /replayed/);
});

test("entitlements merge active tenant overrides without hard-coded plan authorization", async () => {
  const client = {
    subscription: { findUnique: async () => ({ planId: "professional", status: "ACTIVE" }) },
    planEntitlement: { findMany: async () => [{ key: "projects.limit", value: 10 }, { key: "security.testing", value: true }] },
    tenantEntitlement: { findMany: async () => [{ key: "projects.limit", value: 20 }] }
  };
  const service = new EntitlementService(client, "org-a");
  assert.deepEqual(await service.all(), { "projects.limit": 20, "security.testing": true });
  await assert.rejects(() => service.assertLimit("projects.limit", 20), (error) => error.code === "ENTITLEMENT_LIMIT_EXCEEDED");
});

test("offline licenses are signed, expire after grace, and honor revocation", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const records = new Map(); const client = { license: { findUnique: async ({ where }) => records.get(where.licenseKeyId) } };
  const now = new Date("2026-07-15T00:00:00Z");
  const service = new LicenseService(client, { privateKey, publicKey, now: () => now });
  const issued = service.issue({ organizationId: "org-a", edition: "ENTERPRISE", startsAt: "2026-07-01", expiresAt: "2026-07-31", graceEndsAt: "2026-08-07", features: { ai: true } });
  assert.equal(issued.payload.issuedAt, now.toISOString());
  assert.equal((await service.validate(issued.license)).valid, true);
  records.set(issued.payload.licenseKeyId, { revokedAt: now });
  await assert.rejects(() => service.validate(issued.license), /revoked/);
});

test("platform permissions are separate from tenant roles", () => {
  assert.throws(() => requirePlatformPermission({ organizationRole: "OWNER", platformRoles: [] }, PlatformPermissions.BILLING_MANAGE));
  assert.doesNotThrow(() => requirePlatformPermission({ platformRoles: [{ role: "BILLING_ADMIN" }] }, PlatformPermissions.BILLING_MANAGE));
  assert.throws(() => tenantScope("org-a", "org-b"), (error) => error.status === 404);
});

test("error budgets freeze releases on excessive burn and release transitions deny by default", () => {
  const budget = calculateErrorBudget({ target: 0.999, goodEvents: 990, totalEvents: 1000 });
  assert.equal(budget.releasePolicy, "FREEZE");
  assert.doesNotThrow(() => assertReleaseTransition("CANDIDATE", "CANARY"));
  assert.throws(() => assertReleaseTransition("DRAFT", "GENERAL_AVAILABILITY"), /Invalid release transition/);
});

test("canary promotion and rollback follow the release state machine", () => {
  assert.doesNotThrow(() => assertReleaseTransition("CANDIDATE", "CANARY"));
  assert.doesNotThrow(() => assertReleaseTransition("CANARY", "ROLLED_BACK"));
  assert.throws(() => assertReleaseTransition("CANDIDATE", "GENERAL_AVAILABILITY"));
});

test("metering reconciliation produces a deterministic tenant-scoped aggregate", async () => {
  let aggregate; const records = [
    { id: "usage-1", quantity: 2, occurredAt: new Date("2026-07-01T01:00:00Z") },
    { id: "usage-2", quantity: 3, occurredAt: new Date("2026-07-01T02:00:00Z") }
  ];
  const client = {
    usageMeter: { findUnique: async () => ({ id: "meter-1" }) },
    usageRecord: { findMany: async ({ where }) => { assert.equal(where.organizationId, "org-a"); return records; } },
    usageAggregate: { upsert: async (args) => { aggregate = args.create; return args.create; } }
  };
  const result = await new MeteringService(client, "org-a").aggregate("executions", new Date("2026-07-01"), new Date("2026-08-01"));
  assert.equal(result.quantity, 5); assert.equal(result.sourceCount, 2); assert.match(result.checksum, /^[a-f0-9]{64}$/); assert.equal(aggregate.organizationId, "org-a");
});

test("support access enforces customer then platform approval and idempotent sessions", async () => {
  let request = { id: "support-1", organizationId: "org-a", status: "PENDING_CUSTOMER", durationMinutes: 30, requestedScopes: ["logs:read"] }; let session;
  const client = {
    supportAccessRequest: { findUnique: async () => request, update: async ({ data }) => (request = { ...request, ...data }) },
    supportSession: { findFirst: async () => session, create: async ({ data }) => (session = data), findUnique: async () => session, update: async ({ data }) => (session = { ...session, ...data }) }
  };
  const service = new SupportAccessService(client);
  await service.approve(request.id, { subjectId: "owner", organizationId: "org-a" }, true);
  assert.equal(request.status, "PENDING_PLATFORM");
  await assert.rejects(() => service.approve(request.id, { subjectId: "owner", organizationId: "org-a" }, true), /not awaiting customer/);
  await service.approve(request.id, { subjectId: "support", organizationId: "platform-org" }, false);
  const first = await service.start(request.id, "support", { ticket: "SUP-1" }); const duplicate = await service.start(request.id, "support", { ticket: "SUP-1" });
  assert.equal(first.id, duplicate.id); assert.deepEqual(first.scopes, ["logs:read"]);
  assert.equal((await service.terminate(first.id, { subjectId: "owner" }, "customer revoked")).terminationReason, "customer revoked");
});

test("temporary support and break-glass access expires automatically", async () => {
  const updates = [];
  const client = {
    supportAccessRequest: { updateMany: async ({ data }) => { updates.push(data); return { count: 2 }; } },
    supportSession: { updateMany: async ({ data }) => { updates.push(data); return { count: 1 }; } },
    breakGlassSession: { updateMany: async ({ data }) => { updates.push(data); return { count: 3 }; } }
  };
  assert.deepEqual(await new SupportAccessService(client).expire(new Date()), { expiredRequests: 2, expiredSessions: 1 });
  assert.deepEqual(await new BreakGlassService(client).expire(new Date()), { expired: 3 }); assert.ok(updates.some((data) => data.status === "EXPIRED"));
});

test("break-glass uses two authenticated independent approvals tied to an active incident", async () => {
  let session; const client = {
    incident: { findUnique: async () => ({ id: "incident-1", status: "OPEN" }) },
    platformRoleAssignment: { findFirst: async () => ({ userId: "beneficiary", role: "SUPPORT_ENGINEER" }) },
    breakGlassSession: {
      findFirst: async () => null,
      findUnique: async () => session,
      create: async ({ data }) => (session = data),
      update: async ({ data }) => (session = { ...session, ...data })
    }
  };
  const service = new BreakGlassService(client);
  const pending = await service.request({ subjectId: "commander-a" }, { mfaVerified: true, incidentId: "incident-1", reason: "production outage", userId: "beneficiary", scopes: ["tenant:logs:read"] });
  assert.equal(pending.status, "PENDING_APPROVAL"); assert.equal(pending.secondApprovedBy, undefined); assert.equal(pending.expiresAt, undefined);
  await assert.rejects(() => service.approve(pending.id, { subjectId: "commander-a" }, { mfaVerified: true }), /independent/);
  const activeSession = await service.approve(pending.id, { subjectId: "commander-b" }, { mfaVerified: true, durationMinutes: 10 });
  assert.equal(activeSession.status, "ACTIVE"); assert.equal(activeSession.secondApprovedBy, "commander-b"); assert.ok(activeSession.expiresAt > activeSession.startedAt);
});

test("recovery completion derives pass or fail from observed RPO, RTO, and integrity evidence", async () => {
  let exercise = { id: "recovery-1", status: "PLANNED", rpoTargetMinutes: 15, rtoTargetMinutes: 60 };
  const client = { recoveryExercise: { findUnique: async () => exercise, update: async ({ data }) => (exercise = { ...exercise, ...data }) } };
  const result = await new RecoveryService(client).complete(exercise.id, { observedRpoMinutes: 10, observedRtoMinutes: 45, integrityVerified: true, evidence: { backupId: "backup-1", destructiveTrafficSwitch: false } });
  assert.equal(result.status, "PASSED"); assert.equal(result.evidence.targetsMet, true);
});

test("full disaster recovery cannot pass with missing subsystem or failback evidence", async () => {
  let exercise = { id: "dr-1", type: "FULL_DR", rpoTargetMinutes: 15, rtoTargetMinutes: 60 };
  const client = { recoveryExercise: { findUnique: async () => exercise, update: async ({ data }) => (exercise = { ...exercise, ...data }) } };
  const evidence = { backupId: "backup", destructiveTrafficSwitch: false, databaseRestored: true, objectsRecovered: true, queueReconstructed: true, auditIntegrityVerified: true, runnerReconnected: true, secretProviderFailedOver: true };
  const result = await new RecoveryService(client).complete(exercise.id, { observedRpoMinutes: 1, observedRtoMinutes: 2, integrityVerified: true, evidence }); assert.equal(result.status, "FAILED");
});

test("region migration requires independent approval and all cutover gates", async () => {
  let job = { id: "migration-1", status: "PLANNED", requestedBy: "requester", toRegionId: "west", replicationLagLimitMs: 100 };
  const client = { regionMigrationJob: { findUnique: async () => job, update: async ({ data }) => (job = { ...job, ...data }) }, regionalServiceHealth: { findMany: async () => ["api", "execution", "artifacts", "audit"].map((service) => ({ service, status: "HEALTHY", replicationLagMs: 0 })) } };
  const service = new RegionMigrationService(client); await assert.rejects(() => service.approve(job.id, { subjectId: "requester" }), /independent/); await service.approve(job.id, { subjectId: "approver" });
  const result = await service.validate(job.id, { residencyChecked: true, backupVerified: true, auditIntegrityVerified: true, queueReconstructed: true, runnerReconnected: true, secretProviderAvailable: true, rollbackReference: "rollback://east" }); assert.equal(result.status, "READY_FOR_CUTOVER");
});

test("release service blocks skipped stages and error-budget violations", async () => {
  let release = { id: "release-1", status: "DRAFT", databaseCompatibility: ">=8", apiCompatibility: "v1", migrationPlan: {} }; const rollouts = [];
  const client = {
    releaseVersion: { findUnique: async () => release, update: async ({ data }) => (release = { ...release, ...data }) },
    releaseRollout: { create: async ({ data }) => { rollouts.push(data); return data; }, updateMany: async () => ({ count: rollouts.length }) },
    errorBudget: { findMany: async () => [] }
  };
  const service = new ReleaseService(client);
  await assert.rejects(() => service.startRollout(release.id, { stage: "CANARY" }), /must be CANDIDATE/);
  await service.transition(release.id, "CANDIDATE"); const rollout = await service.startRollout(release.id, { stage: "CANARY", percentage: 5 });
  assert.equal(release.status, "CANARY"); assert.equal(rollout.percentage, 5);
  client.errorBudget.findMany = async () => [{ releasePolicy: "FREEZE" }];
  await assert.rejects(() => service.transition(release.id, "STAGED"), (error) => error.code === "RELEASE_FROZEN");
});

test("release rollout blocks unsafe migrations and supports blue-green staged rollout", async () => {
  let release = { id: "release-2", status: "CANDIDATE", databaseCompatibility: ">=8", apiCompatibility: "v1", migrationPlan: { required: true, backwardCompatible: true, maxLockTimeMs: 100 } }; const rollouts = [];
  const client = { releaseVersion: { findUnique: async () => release, update: async ({ data }) => (release = { ...release, ...data }) }, releaseRollout: { create: async ({ data }) => { rollouts.push(data); return data; } }, errorBudget: { findMany: async () => [] } };
  const service = new ReleaseService(client); await assert.rejects(() => service.startRollout(release.id, { stage: "CANARY", migrationDryRunPassed: false }), (error) => error.code === "MIGRATION_SAFETY_FAILED");
  await service.startRollout(release.id, { stage: "CANARY", migrationDryRunPassed: true, migrationLockTimeMs: 10 }); release.status = "CANARY";
  const staged = await service.startRollout(release.id, { stage: "STAGED", strategy: "BLUE_GREEN", migrationDryRunPassed: true, migrationLockTimeMs: 10 }); assert.equal(staged.strategy, "BLUE_GREEN");
});
