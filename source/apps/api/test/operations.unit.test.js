import assert from "node:assert/strict";
import test from "node:test";
import { ApiLifecycleService, BillingAdjustmentService, BillingLifecycleService, CapacityPlanningService, CostManagementService, IncidentControlService, OffboardingWorkflowService, StatusService } from "../src/operations.js";

test("billing lifecycle normalizes signed provider events into subscription state", async () => {
  let subscription = { organizationId: "org-a", planId: "plan-old", status: "ACTIVE" }; let webhookStatus; const events = [];
  const client = {
    organization: { findUnique: async () => ({ id: "org-a" }) }, subscription: { findUnique: async () => subscription, update: async ({ data }) => (subscription = { ...subscription, ...data }) }, subscriptionPlan: { findUnique: async () => ({ id: "plan-pro", enabled: true }) },
    billingEvent: { create: async ({ data }) => { events.push(data); return data; } }, billingWebhookEvent: { update: async ({ data }) => { webhookStatus = data; return data; } }, invoice: { upsert: async () => ({}) }
  };
  const payload = JSON.stringify({ id: "evt-1", type: "invoice.payment_failed", data: { object: { metadata: { organizationId: "org-a" } } } });
  const result = await new BillingLifecycleService(client).process("stripe", { duplicate: false, event: { id: "webhook-1", providerEventId: "evt-1", status: "VERIFIED" } }, payload);
  assert.equal(subscription.status, "PAST_DUE"); assert.equal(events[0].type, "PAYMENT_FAILED"); assert.equal(webhookStatus.status, "PROCESSED"); assert.equal(result.duplicate, false);
});

test("large billing corrections require an independent approver and create additive usage", async () => {
  let adjustment; const usage = []; const client = {
    organization: { findUnique: async () => ({ id: "org-a" }) }, usageMeter: { findUnique: async () => ({ id: "meter-1", key: "executions" }) },
    billingAdjustment: { create: async ({ data }) => (adjustment = data), findUnique: async () => adjustment, update: async ({ data }) => (adjustment = { ...adjustment, ...data }) },
    usageRecord: { create: async ({ data }) => { usage.push(data); return data; }, findUnique: async () => usage[0] }, billingEvent: { create: async ({ data }) => data }
  };
  const service = new BillingAdjustmentService(client, { largeCorrectionThreshold: 10 }); const pending = await service.request({ subjectId: "billing-a" }, { organizationId: "org-a", meterKey: "executions", quantity: -20, reason: "duplicate provider batch", periodStart: "2026-07-01", periodEnd: "2026-08-01" });
  assert.equal(pending.status, "PENDING_APPROVAL"); await assert.rejects(() => service.approve(pending.id, { subjectId: "billing-a" }), /independent/);
  const applied = await service.approve(pending.id, { subjectId: "billing-b" }); assert.equal(applied.status, "APPLIED"); assert.equal(usage[0].quantity, -20);
});

test("status service separates public and tenant-private history and rejects raw contacts", async () => {
  const client = { productionService: { findMany: async () => [{ key: "api" }] }, regionalServiceHealth: { findMany: async () => [] }, serviceStatusEvent: { findMany: async ({ where }) => where.visibility === "PUBLIC" ? [{ component: "api", status: "DEGRADED", startedAt: new Date(Date.now() - 1000), endedAt: null }] : [], create: async ({ data }) => data }, incident: { findMany: async () => [] }, maintenanceWindow: { findMany: async () => [] }, statusSubscriber: { upsert: async ({ create }) => create } };
  const status = new StatusService(client); assert.equal((await status.snapshot()).components.api, "DEGRADED");
  assert.ok((await status.snapshot()).uptime.api.availability < 1);
  await assert.rejects(() => status.subscribe({ contactReference: "person@example.com", channel: "EMAIL" }), /provider contact reference/);
  assert.equal((await status.subscribe({ contactReference: "status-contact://contacts/42", channel: "EMAIL" })).channel, "EMAIL");
});

test("incident controls require an active incident and persist reversible control evidence", async () => {
  let flag = { id: "flag-ai", key: "external-ai.enabled", killSwitch: false }; let control;
  const client = { incident: { findUnique: async () => ({ id: "inc-1", status: "OPEN" }) }, featureFlag: { findUnique: async () => flag, update: async ({ data }) => (flag = { ...flag, ...data }) }, operationalControlAction: { create: async ({ data }) => (control = data) }, incidentEvent: { create: async ({ data }) => data } };
  const result = await new IncidentControlService(client).apply({ subjectId: "commander" }, "inc-1", { action: "DISABLE_EXTERNAL_AI", reason: "provider leak investigation" });
  assert.equal(flag.killSwitch, true); assert.equal(result.previousValue.killSwitch, false); assert.equal(control.action, "DISABLE_EXTERNAL_AI");
});

test("offboarding requires independent approval and blocks at active legal hold", async () => {
  let job = { id: "off-1", organizationId: "org-a", requestedBy: "owner", status: "PENDING_APPROVAL", currentStep: 0, evidence: {}, deletionAfter: new Date(0) }; const client = {
    tenantOffboardingJob: { findUnique: async () => job, update: async ({ data }) => (job = { ...job, ...data }) }, featureFlag: { findUnique: async () => ({ id: "flag-execution" }) }, featureFlagAssignment: { create: async () => ({}) }, serviceAccountToken: { updateMany: async () => ({ count: 0 }) }, runnerInstance: { updateMany: async () => ({ count: 0 }) }, secretReference: { updateMany: async () => ({ count: 0 }) }, legalHold: { count: async () => 1 }
  };
  const workflow = new OffboardingWorkflowService(client); await assert.rejects(() => workflow.approve(job.id, { subjectId: "owner" }), /independent/); await workflow.approve(job.id, { subjectId: "compliance" });
  await workflow.advance(job.id, { subjectId: "compliance" }); await workflow.advance(job.id, { subjectId: "compliance" }, { exportReference: "export://org-a/archive" }); await workflow.advance(job.id, { subjectId: "compliance" }); await workflow.advance(job.id, { subjectId: "compliance" }); await workflow.advance(job.id, { subjectId: "compliance" }); const blocked = await workflow.advance(job.id, { subjectId: "compliance" });
  assert.equal(blocked.status, "BLOCKED_LEGAL_HOLD"); assert.equal(blocked.currentStep, 5);
});

test("API lifecycle enforces compatibility windows, client versions, and sunset", async () => {
  let policy = { id: "api-v1", apiVersion: "v1", status: "ACTIVE", compatibilityWindowDays: 30, minimumClientVersion: "2.0.0", sunsetAt: null }; const notifications = [];
  const client = { apiLifecyclePolicy: { findUnique: async () => policy, update: async ({ data }) => (policy = { ...policy, ...data }) }, customerNotification: { create: async ({ data }) => { notifications.push(data); return data; } } };
  const service = new ApiLifecycleService(client); await assert.rejects(() => service.deprecate(policy.id, { subjectId: "release" }, { sunsetAt: new Date(Date.now() + 5 * 86400000), replacementVersion: "v2", migrationGuide: "guide://v2" }), /compatibility window/);
  await service.deprecate(policy.id, { subjectId: "release" }, { sunsetAt: new Date(Date.now() + 31 * 86400000), replacementVersion: "v2", migrationGuide: "guide://v2" }); assert.equal(notifications.length, 1);
  await assert.rejects(() => service.validate("v1", "1.0.0"), (error) => error.code === "CLIENT_UPGRADE_REQUIRED");
});

test("cost aggregation attributes tenant cost, margin, anomalies, and budget", async () => {
  const aggregates = []; const client = { platformCostRecord: { findMany: async () => [{ id: "c1", organizationId: "org-a", category: "kubernetes", regionId: "local", amount: 8, occurredAt: new Date() }, { id: "c2", organizationId: "org-a", category: "kubernetes", regionId: "local", amount: 4, occurredAt: new Date() }] }, costAggregate: { upsert: async ({ create }) => { aggregates.push(create); return create; } } };
  const result = await new CostManagementService(client).aggregate({ organizationId: "org-a", periodStart: "2026-07-01", periodEnd: "2026-08-01", dimensionType: "category", revenueByDimension: { kubernetes: 20 }, anomalyThreshold: 10, budget: 11 });
  assert.equal(result[0].cost, 12); assert.equal(result[0].marginEstimate, 8); assert.equal(result[0].anomaly, true); assert.equal(result[0].budgetExceeded, true);
});

test("platform cost aggregation uses a non-null idempotent scope", async () => {
  let request; const client = { platformCostRecord: { findMany: async () => [{ id: "c-platform", organizationId: null, category: "network", amount: 2, occurredAt: new Date() }] }, costAggregate: { upsert: async (input) => { request = input; return input.create; } } };
  await new CostManagementService(client).aggregate({ periodStart: "2026-07-01", periodEnd: "2026-08-01", dimensionType: "category" });
  assert.equal(request.create.scopeKey, "platform"); assert.equal(request.where.scopeKey_periodStart_periodEnd_dimensionType_dimensionKey.scopeKey, "platform");
});

test("capacity forecasts preserve upper cost bounds and headroom", async () => {
  const client = { capacityForecast: { create: async ({ data }) => data } }; const result = await new CapacityPlanningService(client).forecast({ service: "api", regionId: "local", resource: "requests", currentUsage: 60, currentCapacity: 100, growthPerDay: 1, horizonDays: 30, maxUtilization: 0.8 });
  assert.equal(result.forecastUsage, 90); assert.equal(result.upperBound, 80); assert.match(result.recommendation, /Scale/);
});
