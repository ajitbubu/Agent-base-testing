import assert from "node:assert/strict";
import test from "node:test";
import { prisma } from "../src/prisma.js";
import { BillingAdjustmentService, BillingLifecycleService, CostManagementService, OffboardingWorkflowService, StatusService } from "../src/operations.js";
import { RecoveryService, RegionMigrationService } from "../src/production.js";

const enabled = process.env.RUN_DATABASE_INTEGRATION === "1"; const integration = enabled ? test : test.skip;
const org = "m8-operations-org"; const planId = "m8-operations-plan"; const meterId = "m8-operations-meter";

test.before(async () => {
  if (!enabled) return;
  await prisma.organization.upsert({ where: { id: org }, update: {}, create: { id: org, name: "M8 Operations" } });
  await prisma.subscriptionPlan.upsert({ where: { key: "m8-operations" }, update: {}, create: { id: planId, key: "m8-operations", name: "M8 Operations", edition: "TEST" } });
  await prisma.subscription.upsert({ where: { organizationId: org }, update: { status: "ACTIVE", planId }, create: { id: "m8-operations-subscription", organizationId: org, planId, status: "ACTIVE" } });
  await prisma.usageMeter.upsert({ where: { key: "m8-adjustments" }, update: {}, create: { id: meterId, key: "m8-adjustments", unit: "units", aggregation: "SUM" } });
  for (const region of ["m8-ops-a", "m8-ops-b"]) await prisma.region.upsert({ where: { key: region }, update: {}, create: { id: `region-${region}`, key: region, name: region, provider: "TEST", role: region.endsWith("a") ? "ACTIVE" : "PASSIVE" } });
  await prisma.tenantRegionAssignment.upsert({ where: { organizationId: org }, update: {}, create: { id: "m8-ops-policy", organizationId: org, homeRegionId: "m8-ops-a", permittedExecutionRegions: ["m8-ops-a", "m8-ops-b"], aiRegions: ["m8-ops-a"], backupRegionId: "m8-ops-b" } });
  for (const service of ["api", "execution", "artifacts", "audit"]) await prisma.regionalServiceHealth.upsert({ where: { regionId_service: { regionId: "m8-ops-b", service } }, update: { status: "HEALTHY", replicationLagMs: 0 }, create: { id: `m8-ops-health-${service}`, regionId: "m8-ops-b", service, status: "HEALTHY", replicationLagMs: 0 } });
});

integration("billing provider lifecycle persists failed payment and replay-safe operational state", async () => {
  const webhook = await prisma.billingWebhookEvent.create({ data: { id: `m8-webhook-${Date.now()}`, provider: "stripe", providerEventId: `evt-${Date.now()}`, payloadHash: "test", signatureVerified: true, status: "VERIFIED" } });
  const payload = JSON.stringify({ id: webhook.providerEventId, type: "invoice.payment_failed", data: { object: { metadata: { organizationId: org } } } });
  const processed = await new BillingLifecycleService(prisma).process("stripe", { event: webhook, duplicate: false }, payload); assert.equal(processed.event.type, "PAYMENT_FAILED");
  assert.equal((await prisma.subscription.findUnique({ where: { organizationId: org } })).status, "PAST_DUE"); assert.equal((await prisma.billingWebhookEvent.findUnique({ where: { id: webhook.id } })).status, "PROCESSED");
});

integration("large usage correction requires independent approval and remains reproducible", async () => {
  const service = new BillingAdjustmentService(prisma, { largeCorrectionThreshold: 10 }); const pending = await service.request({ subjectId: "billing-a" }, { organizationId: org, meterKey: "m8-adjustments", quantity: 20, reason: "integration correction", periodStart: "2026-07-01", periodEnd: "2026-08-01" }); assert.equal(pending.status, "PENDING_APPROVAL");
  const applied = await service.approve(pending.id, { subjectId: "billing-b" }); assert.equal(applied.status, "APPLIED"); assert.equal(await prisma.usageRecord.count({ where: { organizationId: org, idempotencyKey: `billing-adjustment:${pending.id}` } }), 1);
});

integration("public status excludes tenant-private events", async () => {
  const status = new StatusService(prisma); const privateEvent = await status.publish({ subjectId: "incident-commander" }, { component: "api", status: "DEGRADED", message: "tenant-specific degradation", visibility: "PRIVATE", organizationId: org });
  assert.equal((await status.snapshot()).history.some((item) => item.id === privateEvent.id), false); assert.equal((await status.snapshot({ organizationId: org, privateView: true })).history.some((item) => item.id === privateEvent.id), true);
});

integration("cost management provides tenant and regional attribution with margin evidence", async () => {
  const service = new CostManagementService(prisma); const key = `m8-cost-${Date.now()}`; await service.record({ organizationId: org, regionId: "m8-ops-a", category: "kubernetes", provider: "test", quantity: 1, unit: "pod-hour", amount: 3.5, idempotencyKey: key, occurredAt: "2026-07-15" });
  const values = await service.aggregate({ organizationId: org, periodStart: "2026-07-01", periodEnd: "2026-08-01", dimensionType: "region", revenueByDimension: { "m8-ops-a": 10 }, budget: 3 }); assert.equal(values[0].dimensionKey, "m8-ops-a"); assert.equal(Number(values[0].marginEstimate), 6.5); assert.equal(values[0].budgetExceeded, true);
});

integration("regional migration validates replication, recovery, runner, secret, and rollback evidence", async () => {
  const job = await prisma.regionMigrationJob.create({ data: { id: `m8-migration-${Date.now()}`, organizationId: org, fromRegionId: "m8-ops-a", toRegionId: "m8-ops-b", requestedBy: "owner", replicationLagLimitMs: 1000 } }); const service = new RegionMigrationService(prisma);
  await service.approve(job.id, { subjectId: "platform-region-admin" }); const ready = await service.validate(job.id, { residencyChecked: true, backupVerified: true, auditIntegrityVerified: true, queueReconstructed: true, runnerReconnected: true, secretProviderAvailable: true, rollbackReference: "rollback://m8-ops-a" }); assert.equal(ready.status, "READY_FOR_CUTOVER");
});

integration("full DR and offboarding workflows persist evidence without claiming unverified success", async () => {
  const recovery = new RecoveryService(prisma); const exercise = await recovery.exercise({ type: "FULL_DR", regionId: "m8-ops-a", targetRegionId: "m8-ops-b", rpoTargetMinutes: 15, rtoTargetMinutes: 60 }, "compliance"); const evidence = { backupId: "synthetic-integration-backup", destructiveTrafficSwitch: false, databaseRestored: true, objectsRecovered: true, queueReconstructed: true, auditIntegrityVerified: true, runnerReconnected: true, secretProviderFailedOver: true, failbackValidated: true }; const completed = await recovery.complete(exercise.id, { observedRpoMinutes: 5, observedRtoMinutes: 20, integrityVerified: true, evidence }); assert.equal(completed.status, "PASSED");
  await prisma.subscription.update({ where: { organizationId: org }, data: { status: "ACTIVE" } }); const job = await prisma.tenantOffboardingJob.create({ data: { id: `m8-offboarding-${Date.now()}`, organizationId: org, requestedBy: "owner", reason: "integration", deletionAfter: new Date(0) } }); const workflow = new OffboardingWorkflowService(prisma); await workflow.approve(job.id, { subjectId: "compliance" });
  for (let step = 0; step < 12; step += 1) { const input = step === 1 ? { exportReference: "export://m8/archive" } : step === 7 ? { confirmDestructive: true, deletionEvidenceReference: "deletion://provider/m8" } : step === 8 ? { providerDeletionVerified: true } : step === 10 ? { retentionBasis: "contract" } : {}; await workflow.advance(job.id, { subjectId: "compliance" }, input); }
  const offboarded = await prisma.tenantOffboardingJob.findUnique({ where: { id: job.id } }); assert.equal(offboarded.status, "COMPLETED"); assert.ok(offboarded.deletionCertificateId);
});

test.after(async () => {
  if (!enabled) return;
  await prisma.featureFlagAssignment.deleteMany({ where: { organizationId: org } }); await prisma.deletionCertificate.deleteMany({ where: { organizationId: org } }); await prisma.tenantOffboardingJob.deleteMany({ where: { organizationId: org } }); await prisma.recoveryExercise.deleteMany({ where: { regionId: { in: ["m8-ops-a", "m8-ops-b"] } } }); await prisma.regionMigrationJob.deleteMany({ where: { organizationId: org } });
  await prisma.serviceStatusEvent.deleteMany({ where: { organizationId: org } }); await prisma.costAggregate.deleteMany({ where: { organizationId: org } }); await prisma.platformCostRecord.deleteMany({ where: { organizationId: org } }); await prisma.billingAdjustment.deleteMany({ where: { organizationId: org } }); await prisma.usageRecord.deleteMany({ where: { organizationId: org } }); await prisma.billingEvent.deleteMany({ where: { organizationId: org } }); await prisma.billingWebhookEvent.deleteMany({ where: { provider: "stripe", providerEventId: { startsWith: "evt-" } } });
  await prisma.subscription.deleteMany({ where: { organizationId: org } }); await prisma.subscriptionPlan.deleteMany({ where: { id: planId } }); await prisma.usageMeter.deleteMany({ where: { id: meterId } }); await prisma.regionalServiceHealth.deleteMany({ where: { regionId: { in: ["m8-ops-a", "m8-ops-b"] } } }); await prisma.tenantRegionAssignment.deleteMany({ where: { organizationId: org } }); await prisma.region.deleteMany({ where: { key: { in: ["m8-ops-a", "m8-ops-b"] } } }); await prisma.organization.deleteMany({ where: { id: org } }); await prisma.$disconnect();
});
