import assert from "node:assert/strict";
import test from "node:test";
import { prisma } from "../src/prisma.js";
import { BreakGlassService, MeteringService, OffboardingService, RecoveryService, RegionRoutingService, SupportAccessService } from "../src/production.js";

const enabled = process.env.RUN_DATABASE_INTEGRATION === "1";
const integration = enabled ? test : test.skip;
const org = "m8-production-org";

test.before(async () => {
  if (!enabled) return;
  await prisma.organization.upsert({ where: { id: org }, update: {}, create: { id: org, name: "M8 Production Test" } });
  await prisma.region.upsert({ where: { key: "m8-local" }, update: {}, create: { id: "region-m8-local", key: "m8-local", name: "M8 Local", provider: "TEST", role: "ACTIVE" } });
  await prisma.tenantRegionAssignment.upsert({ where: { organizationId: org }, update: { permittedExecutionRegions: ["m8-local"] }, create: { id: "m8-region-policy", organizationId: org, homeRegionId: "m8-local", permittedExecutionRegions: ["m8-local"], aiRegions: ["m8-local"] } });
  await prisma.regionalServiceHealth.upsert({ where: { regionId_service: { regionId: "m8-local", service: "execution" } }, update: { status: "HEALTHY" }, create: { id: "m8-execution-health", regionId: "m8-local", service: "execution", status: "HEALTHY" } });
  await prisma.subscriptionPlan.upsert({ where: { key: "m8-test" }, update: {}, create: { id: "plan-m8-test", key: "m8-test", name: "M8 Test", edition: "TEST" } });
  await prisma.subscription.upsert({ where: { organizationId: org }, update: { planId: "plan-m8-test", status: "ACTIVE" }, create: { id: "subscription-m8-test", organizationId: org, planId: "plan-m8-test", status: "ACTIVE" } });
  await prisma.usageMeter.upsert({ where: { key: "m8-executions" }, update: {}, create: { id: "meter-m8-executions", key: "m8-executions", unit: "runs", aggregation: "SUM" } });
});

integration("seeded tenant has an isolated home region, plan, entitlements, and healthy execution route", async () => {
  const policy = await new RegionRoutingService(prisma).policy(org);
  assert.equal(policy.homeRegionId, "m8-local");
  assert.equal((await new RegionRoutingService(prisma).select({ organizationId: org })).regionId, "m8-local");
  assert.equal((await prisma.subscription.findUnique({ where: { organizationId: org } })).planId, "plan-m8-test");
});

integration("usage records are idempotent and isolated by organization", async () => {
  const key = `production-integration-${Date.now()}`; const metering = new MeteringService(prisma, org);
  const first = await metering.record({ meterKey: "m8-executions", idempotencyKey: key, quantity: 1, source: "integration-test" });
  const duplicate = await metering.record({ meterKey: "m8-executions", idempotencyKey: key, quantity: 1, source: "integration-test" });
  assert.equal(first.id, duplicate.id);
  assert.equal(await prisma.usageRecord.count({ where: { organizationId: org, idempotencyKey: key } }), 1);
  const periodStart = new Date(first.occurredAt.getTime() - 1000); const periodEnd = new Date(first.occurredAt.getTime() + 1000);
  const aggregate = await metering.aggregate("m8-executions", periodStart, periodEnd);
  assert.equal(aggregate.quantity, 1); assert.equal(aggregate.sourceCount, 1); assert.match(aggregate.checksum, /^[a-f0-9]{64}$/);
  await prisma.usageAggregate.delete({ where: { id: aggregate.id } });
  await prisma.usageRecord.delete({ where: { id: first.id } });
});

integration("support sessions require ordered approvals and can be revoked by the customer", async () => {
  const service = new SupportAccessService(prisma);
  const request = await service.request(org, "m8-owner", { ticketReference: "M8-SUPPORT", reason: "integration test", requestedScopes: ["logs:read"], durationMinutes: 5 });
  await assert.rejects(() => service.approve(request.id, { subjectId: "m8-support", organizationId: "platform" }, false), /Customer approval/);
  await service.approve(request.id, { subjectId: "m8-owner", organizationId: org }, true);
  await service.approve(request.id, { subjectId: "m8-support", organizationId: "platform" }, false);
  const session = await service.start(request.id, "m8-support", { ticket: "M8-SUPPORT" });
  const terminated = await service.terminate(session.id, { subjectId: "m8-owner" }, "customer revoked");
  assert.equal(terminated.terminationReason, "customer revoked");
  await prisma.supportSession.delete({ where: { id: session.id } }); await prisma.supportAccessRequest.delete({ where: { id: request.id } });
});

integration("break-glass persists a non-active request until an independent second approval", async () => {
  const suffix = Date.now(); const beneficiary = `m8-beneficiary-${suffix}`; const incidentId = `m8-incident-${suffix}`;
  await prisma.platformRoleAssignment.create({ data: { id: `m8-role-${suffix}`, userId: beneficiary, role: "SUPPORT_ENGINEER" } });
  await prisma.incident.create({ data: { id: incidentId, severity: "SEV1", title: "M8 drill", summary: "integration", commanderId: "m8-commander-a", affectedRegions: ["m8-local"], affectedOrganizations: [org], startedAt: new Date() } });
  const service = new BreakGlassService(prisma); const pending = await service.request({ subjectId: "m8-commander-a" }, { mfaVerified: true, incidentId, reason: "restore service", userId: beneficiary, scopes: ["tenant:logs:read"] });
  assert.equal(pending.status, "PENDING_APPROVAL"); assert.equal(pending.secondApprovedBy, null); assert.equal(pending.expiresAt, null);
  const active = await service.approve(pending.id, { subjectId: "m8-commander-b" }, { mfaVerified: true, durationMinutes: 5 });
  assert.equal(active.status, "ACTIVE"); assert.equal(active.secondApprovedBy, "m8-commander-b"); assert.ok(active.expiresAt > active.startedAt);
  await prisma.breakGlassSession.delete({ where: { id: pending.id } }); await prisma.incident.delete({ where: { id: incidentId } }); await prisma.platformRoleAssignment.deleteMany({ where: { userId: beneficiary } });
});

integration("offboarding is staged and legal holds prevent destructive completion", async () => {
  const hold = await prisma.legalHold.create({ data: { id: `m8-hold-${Date.now()}`, organizationId: org, name: "M8 integration hold", reason: "test", scope: { organization: true }, createdBy: "m8-actor" } });
  const job = await new OffboardingService(prisma, org).create("m8-actor", { reason: "integration test", retentionDays: 7 });
  assert.equal(job.status, "BLOCKED_LEGAL_HOLD"); assert.equal(job.legalHoldBlocked, true);
  await prisma.tenantOffboardingJob.delete({ where: { id: job.id } }); await prisma.legalHold.delete({ where: { id: hold.id } });
});

integration("invoice lookups cannot find another tenant through tenant-filtered queries", async () => {
  const invoice = await prisma.invoice.create({ data: { id: `invoice-m8-${Date.now()}`, organizationId: org, number: `M8-${Date.now()}`, status: "OPEN", currency: "USD", subtotal: 1, total: 1, periodStart: new Date("2026-07-01"), periodEnd: new Date("2026-08-01") } });
  assert.equal(await prisma.invoice.findFirst({ where: { id: invoice.id, organizationId: "other-tenant" } }), null);
  await prisma.invoice.delete({ where: { id: invoice.id } });
});

integration("backup verification and recovery exercises persist auditable evidence", async () => {
  const backup = await prisma.backupRecord.create({ data: { id: `backup-m8-${Date.now()}`, organizationId: org, regionId: "m8-local", component: "postgresql", locationReference: "backup://redacted/m8", status: "COMPLETED", encrypted: true, checksum: "sha256:test-only", sizeBytes: 1024n, startedAt: new Date(), completedAt: new Date(), retentionUntil: new Date(Date.now() + 86400000) } });
  const recovery = new RecoveryService(prisma); const verified = await recovery.verifyBackup(backup.id, "m8-actor");
  assert.equal(verified.verification.checksumMatched, true);
  const exercise = await recovery.exercise({ type: "BACKUP_RESTORE", regionId: "m8-local", targetRegionId: "m8-local" }, "m8-actor");
  assert.equal(exercise.status, "PLANNED"); assert.equal(exercise.steps.length >= 5, true);
  const completed = await recovery.complete(exercise.id, { observedRpoMinutes: 1, observedRtoMinutes: 1, integrityVerified: true, evidence: { backupId: backup.id, destructiveTrafficSwitch: false, restoreEnvironment: "isolated" } });
  assert.equal(completed.status, "PASSED"); assert.equal(completed.evidence.targetsMet, true);
  await prisma.recoveryExercise.delete({ where: { id: exercise.id } }); await prisma.backupRecord.delete({ where: { id: backup.id } });
});

test.after(async () => {
  if (!enabled) return;
  await prisma.usageRecord.deleteMany({ where: { organizationId: org } }); await prisma.usageMeter.deleteMany({ where: { id: "meter-m8-executions" } });
  await prisma.subscription.deleteMany({ where: { organizationId: org } }); await prisma.subscriptionPlan.deleteMany({ where: { id: "plan-m8-test" } });
  await prisma.regionalServiceHealth.deleteMany({ where: { regionId: "m8-local" } }); await prisma.tenantRegionAssignment.deleteMany({ where: { organizationId: org } }); await prisma.region.deleteMany({ where: { id: "region-m8-local" } });
  await prisma.organization.deleteMany({ where: { id: org } }); await prisma.$disconnect();
});
