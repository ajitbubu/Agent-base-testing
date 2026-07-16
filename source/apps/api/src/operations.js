import { createHash } from "node:crypto";
import { nanoid } from "nanoid";
import { AppError, AuthorizationError, NotFoundError, ValidationError } from "./errors.js";
import { MeteringService } from "./production.js";

const hash = (value) => createHash("sha256").update(typeof value === "string" ? value : JSON.stringify(value)).digest("hex");
const nowIso = () => new Date().toISOString();
const validDate = (value, name) => { const date = new Date(value); if (!Number.isFinite(date.getTime())) throw new ValidationError(`${name} must be a valid date`); return date; };

const BILLING_TYPES = new Set([
  "TRIAL_STARTED", "SUBSCRIPTION_ACTIVATED", "PLAN_CHANGED", "USAGE_THRESHOLD_REACHED",
  "INVOICE_GENERATED", "PAYMENT_SUCCEEDED", "PAYMENT_FAILED", "SUBSCRIPTION_SUSPENDED",
  "SUBSCRIPTION_CANCELED", "CREDIT_APPLIED", "ENTERPRISE_CONTRACT_UPDATED"
]);

const stripeTypes = Object.freeze({
  "customer.subscription.created": "SUBSCRIPTION_ACTIVATED",
  "customer.subscription.updated": "PLAN_CHANGED",
  "customer.subscription.deleted": "SUBSCRIPTION_CANCELED",
  "invoice.created": "INVOICE_GENERATED",
  "invoice.paid": "PAYMENT_SUCCEEDED",
  "invoice.payment_failed": "PAYMENT_FAILED"
});

export class BillingProviderRegistry {
  constructor() { this.adapters = new Map(); this.register("manual", (payload) => payload); this.register("stripe", (payload) => ({ ...payload.data?.object, type: stripeTypes[payload.type] || payload.type, externalId: payload.id, organizationId: payload.organizationId || payload.data?.object?.metadata?.organizationId, plan: payload.data?.object?.metadata?.plan })); }
  register(provider, normalize) { this.adapters.set(String(provider).toLowerCase(), normalize); return this; }
  normalize(provider, payload) { const adapter = this.adapters.get(String(provider).toLowerCase()); if (!adapter) throw new ValidationError(`Unsupported billing provider ${provider}`); const event = adapter(payload); const type = String(event.type || "").toUpperCase(); if (!BILLING_TYPES.has(type)) throw new ValidationError(`Unsupported billing event ${event.type}`); return { ...event, type }; }
}

export class BillingLifecycleService {
  constructor(client, { registry = new BillingProviderRegistry() } = {}) { Object.assign(this, { client, registry }); }

  async process(provider, webhook, rawPayload) {
    if (webhook.duplicate || webhook.event.status === "PROCESSED") return { event: webhook.event, duplicate: true };
    let payload; try { payload = JSON.parse(rawPayload); } catch { throw new ValidationError("Billing webhook payload must be JSON"); }
    const normalized = this.registry.normalize(provider, payload);
    if (!normalized.organizationId) throw new ValidationError("Billing event has no organization mapping");
    const organization = await this.client.organization.findUnique({ where: { id: normalized.organizationId }, select: { id: true } });
    if (!organization) throw new NotFoundError("Organization");
    const subscription = await this.client.subscription.findUnique({ where: { organizationId: organization.id } });
    const updates = {};
    if (normalized.type === "TRIAL_STARTED") Object.assign(updates, { status: "TRIALING", trialEndsAt: normalized.trialEndsAt ? validDate(normalized.trialEndsAt, "trialEndsAt") : undefined });
    if (["SUBSCRIPTION_ACTIVATED", "PAYMENT_SUCCEEDED"].includes(normalized.type)) Object.assign(updates, { status: "ACTIVE", suspensionReason: null });
    if (normalized.type === "PAYMENT_FAILED") Object.assign(updates, { status: "PAST_DUE", suspensionReason: "PAYMENT_FAILED" });
    if (normalized.type === "SUBSCRIPTION_SUSPENDED") Object.assign(updates, { status: "SUSPENDED", suspensionReason: normalized.reason || "PROVIDER_SUSPENDED" });
    if (normalized.type === "SUBSCRIPTION_CANCELED") Object.assign(updates, { status: "CANCELED", canceledAt: new Date() });
    if (normalized.type === "ENTERPRISE_CONTRACT_UPDATED") Object.assign(updates, { contractStartsAt: normalized.contractStartsAt && validDate(normalized.contractStartsAt, "contractStartsAt"), contractEndsAt: normalized.contractEndsAt && validDate(normalized.contractEndsAt, "contractEndsAt"), renewsAt: normalized.renewsAt && validDate(normalized.renewsAt, "renewsAt"), purchaseOrder: normalized.purchaseOrder, taxMetadata: normalized.taxMetadata || {}, discountMetadata: normalized.discountMetadata || {} });
    if (normalized.type === "PLAN_CHANGED") {
      const plan = await this.client.subscriptionPlan.findUnique({ where: { key: normalized.plan } });
      if (!plan?.enabled) throw new ValidationError("Billing event references an unknown plan"); updates.planId = plan.id;
    }
    if (Object.keys(updates).length) {
      if (!subscription) throw new NotFoundError("Subscription");
      await this.client.subscription.update({ where: { organizationId: organization.id }, data: Object.fromEntries(Object.entries(updates).filter(([, value]) => value !== undefined)) });
    }
    if (normalized.type === "INVOICE_GENERATED") {
      const periodStart = validDate(normalized.periodStart || new Date(), "periodStart"); const periodEnd = validDate(normalized.periodEnd || new Date(periodStart.getTime() + 30 * 86400000), "periodEnd");
      await this.client.invoice.upsert({ where: { providerInvoiceId: normalized.invoiceId || normalized.externalId }, create: { id: nanoid(), organizationId: organization.id, providerInvoiceId: normalized.invoiceId || normalized.externalId, number: normalized.number || normalized.invoiceId || normalized.externalId, status: normalized.status || "OPEN", currency: normalized.currency || "USD", subtotal: Number(normalized.subtotal || 0), tax: Number(normalized.tax || 0), total: Number(normalized.total || 0), periodStart, periodEnd, dueAt: normalized.dueAt ? validDate(normalized.dueAt, "dueAt") : null, metadata: { provider } }, update: { status: normalized.status || "OPEN", subtotal: Number(normalized.subtotal || 0), tax: Number(normalized.tax || 0), total: Number(normalized.total || 0) } });
    }
    const event = await this.client.billingEvent.create({ data: { id: nanoid(), organizationId: organization.id, type: normalized.type, provider: String(provider).toUpperCase(), externalId: normalized.externalId || webhook.event.providerEventId, payload: { webhookEventId: webhook.event.id, normalized: { ...normalized, raw: undefined } } } });
    await this.client.billingWebhookEvent.update({ where: { id: webhook.event.id }, data: { status: "PROCESSED", attempts: { increment: 1 }, processedAt: new Date(), error: null } });
    return { event, duplicate: false };
  }
}

export class BillingAdjustmentService {
  constructor(client, { largeCorrectionThreshold = 100 } = {}) { Object.assign(this, { client, largeCorrectionThreshold }); }
  async request(actor, input) {
    if (!input.organizationId || !input.meterKey || !input.reason || !Number.isFinite(Number(input.quantity)) || Number(input.quantity) === 0) throw new ValidationError("organizationId, meterKey, non-zero quantity, and reason are required");
    const periodStart = validDate(input.periodStart, "periodStart"); const periodEnd = validDate(input.periodEnd, "periodEnd"); if (periodStart >= periodEnd) throw new ValidationError("Correction period is invalid");
    const [organization, meter] = await Promise.all([this.client.organization.findUnique({ where: { id: input.organizationId }, select: { id: true } }), this.client.usageMeter.findUnique({ where: { key: input.meterKey } })]);
    if (!organization || !meter) throw new NotFoundError(!organization ? "Organization" : "Usage meter");
    const large = Math.abs(Number(input.quantity)) >= this.largeCorrectionThreshold;
    const adjustment = await this.client.billingAdjustment.create({ data: { id: nanoid(), organizationId: organization.id, meterKey: meter.key, periodStart, periodEnd, quantity: Number(input.quantity), reason: input.reason, status: large ? "PENDING_APPROVAL" : "APPROVED", requestedBy: actor.subjectId, approvedBy: large ? null : actor.subjectId, approvedAt: large ? null : new Date(), evidence: { ticketReference: input.ticketReference, largeCorrection: large } } });
    return large ? adjustment : this.apply(adjustment);
  }
  async approve(id, actor) {
    const adjustment = await this.client.billingAdjustment.findUnique({ where: { id } });
    if (!adjustment) throw new NotFoundError("Billing adjustment");
    if (adjustment.status !== "PENDING_APPROVAL") throw new ValidationError("Billing adjustment is not awaiting approval");
    if (adjustment.requestedBy === actor.subjectId) throw new AuthorizationError("Large corrections require an independent approver");
    const approved = await this.client.billingAdjustment.update({ where: { id }, data: { status: "APPROVED", approvedBy: actor.subjectId, approvedAt: new Date() } });
    return this.apply(approved);
  }
  async apply(adjustment) {
    const usage = await new MeteringService(this.client, adjustment.organizationId).record({ meterKey: adjustment.meterKey, idempotencyKey: `billing-adjustment:${adjustment.id}`, quantity: adjustment.quantity, source: "billing.adjustment", dimensions: { adjustmentId: adjustment.id, reason: adjustment.reason }, occurredAt: adjustment.periodEnd });
    await this.client.billingEvent.create({ data: { id: nanoid(), organizationId: adjustment.organizationId, type: "USAGE_CORRECTED", provider: "MANUAL", actorId: adjustment.approvedBy, payload: { adjustmentId: adjustment.id, meterKey: adjustment.meterKey, quantity: adjustment.quantity, usageRecordId: usage.id } } });
    return this.client.billingAdjustment.update({ where: { id: adjustment.id }, data: { status: "APPLIED", usageRecordId: usage.id } });
  }
}

export class StatusService {
  constructor(client) { this.client = client; }
  async snapshot({ organizationId, privateView = false } = {}) {
    const windowStart = new Date(Date.now() - 90 * 86400000);
    const where = privateView ? { OR: [{ visibility: "PUBLIC" }, { visibility: "PRIVATE", organizationId }] } : { visibility: "PUBLIC" };
    const [services, regions, events, incidents, maintenance] = await Promise.all([
      this.client.productionService.findMany({ orderBy: { key: "asc" } }), this.client.regionalServiceHealth.findMany({ orderBy: [{ regionId: "asc" }, { service: "asc" }] }),
      this.client.serviceStatusEvent.findMany({ where, orderBy: { startedAt: "desc" }, take: 100 }),
      this.client.incident.findMany({ where: privateView ? { OR: [{ affectedOrganizations: { has: organizationId } }, { affectedOrganizations: { isEmpty: true } }] } : { affectedOrganizations: { isEmpty: true } }, orderBy: { startedAt: "desc" }, take: 50 }),
      this.client.maintenanceWindow.findMany({ where: { endsAt: { gte: new Date(Date.now() - 90 * 86400000) } }, orderBy: { startsAt: "desc" }, take: 50 })
    ]);
    const componentStatus = Object.fromEntries(services.map((service) => { const degraded = events.find((event) => event.component === service.key && !event.endedAt); return [service.key, degraded?.status || "OPERATIONAL"]; }));
    const uptime = Object.fromEntries(services.map((service) => {
      const intervals = events.filter((event) => event.component === service.key && event.status !== "OPERATIONAL").map((event) => [Math.max(windowStart.getTime(), event.startedAt.getTime()), Math.min(Date.now(), (event.endedAt || new Date()).getTime())]).filter(([start, end]) => end > start).sort((left, right) => left[0] - right[0]);
      const merged = []; for (const interval of intervals) { const previous = merged.at(-1); if (previous && interval[0] <= previous[1]) previous[1] = Math.max(previous[1], interval[1]); else merged.push(interval); }
      const unavailableMs = merged.reduce((total, [start, end]) => total + end - start, 0); return [service.key, { windowDays: 90, availability: Math.max(0, 1 - unavailableMs / (90 * 86400000)), unavailableMs }];
    }));
    return { generatedAt: nowIso(), visibility: privateView ? "PRIVATE" : "PUBLIC", components: componentStatus, uptime, regions: regions.map(({ regionId, service, status, checkedAt }) => ({ regionId, service, status, checkedAt })), incidents, maintenance, history: events };
  }
  async publish(actor, input) {
    if (!input.component || !input.status || !input.message) throw new ValidationError("component, status, and message are required");
    if (input.visibility === "PRIVATE" && !input.organizationId) throw new ValidationError("Private status requires organizationId");
    const event = await this.client.serviceStatusEvent.create({ data: { id: nanoid(), component: input.component, regionId: input.regionId, visibility: input.visibility || "PUBLIC", status: input.status, message: input.message, incidentId: input.incidentId, maintenanceId: input.maintenanceId, organizationId: input.organizationId, metadata: { ...(input.metadata || {}), publishedBy: actor.subjectId } } });
    const subscribers = await this.client.statusSubscriber.findMany({ where: { verifiedAt: { not: null }, unsubscribedAt: null, OR: [{ components: { isEmpty: true } }, { components: { has: input.component } }], ...(input.visibility === "PRIVATE" ? { organizationId: input.organizationId } : {}) } });
    if (subscribers.length) await this.client.customerNotification.createMany({ data: subscribers.map((subscriber) => ({ id: nanoid(), organizationId: subscriber.organizationId, type: "STATUS_UPDATE", channel: subscriber.channel, subject: `${input.component}: ${input.status}`, contentReference: `status-event://${event.id}`, relatedType: "status_event", relatedId: event.id, metadata: { subscriberId: subscriber.id, contactReference: subscriber.contactReference } })) });
    return event;
  }
  async subscribe(input, organizationId = null) {
    if (!/^status-contact:\/\/[A-Za-z0-9._/-]+$/.test(input.contactReference || "") || !["EMAIL", "SMS", "WEBHOOK"].includes(input.channel)) throw new ValidationError("A provider contact reference and supported channel are required; raw contact data is not accepted");
    return this.client.statusSubscriber.upsert({ where: { contactReference_channel: { contactReference: input.contactReference, channel: input.channel } }, create: { id: nanoid(), organizationId, contactReference: input.contactReference, channel: input.channel, components: input.components || [] }, update: { organizationId, components: input.components || [], unsubscribedAt: null } });
  }
  async verifySubscriber(id, verificationReference) { if (!/^verification:\/\//.test(verificationReference || "")) throw new ValidationError("Provider verification reference is required"); const subscriber = await this.client.statusSubscriber.findUnique({ where: { id } }); if (!subscriber || subscriber.unsubscribedAt) throw new NotFoundError("Status subscriber"); return this.client.statusSubscriber.update({ where: { id }, data: { verifiedAt: new Date() } }); }
}

export class NotificationDeliveryService {
  constructor(client) { this.client = client; }
  async deliver(id, actor, input) { const item = await this.client.customerNotification.findUnique({ where: { id } }); if (!item) throw new NotFoundError("Notification"); if (item.status === "DELIVERED") return item; if (!/^delivery:\/\//.test(input.deliveryReference || "")) throw new ValidationError("Provider delivery reference is required"); const delivered = await this.client.customerNotification.update({ where: { id }, data: { status: "DELIVERED", deliveredAt: new Date(), metadata: { ...item.metadata, deliveryReference: input.deliveryReference, deliveredBy: actor.subjectId } } }); if (delivered.organizationId) await new MeteringService(this.client, delivered.organizationId).record({ meterKey: "notifications", idempotencyKey: delivered.id, quantity: 1, source: "notification.delivered", dimensions: { channel: delivered.channel, type: delivered.type } }); return delivered; }
}

const CONTROL_ACTIONS = new Set(["DISABLE_EXTERNAL_AI", "DISABLE_SECURITY_SCANNING", "PAUSE_PERFORMANCE_TESTING", "STOP_ALL_EXECUTIONS", "STOP_TENANT", "REVOKE_RUNNER", "DISABLE_PROVIDER", "SWITCH_REGION", "ENABLE_MAINTENANCE_MODE", "ROTATE_PLATFORM_CREDENTIALS", "SUSPEND_SUPPORT_ACCESS"]);
const actionFlag = Object.freeze({ DISABLE_EXTERNAL_AI: "external-ai.enabled", DISABLE_SECURITY_SCANNING: "security.enabled", PAUSE_PERFORMANCE_TESTING: "performance.enabled", STOP_ALL_EXECUTIONS: "execution.enabled", ENABLE_MAINTENANCE_MODE: "maintenance.enabled" });

export class IncidentControlService {
  constructor(client) { this.client = client; }
  async apply(actor, incidentId, input) {
    const action = String(input.action || "").toUpperCase(); if (!CONTROL_ACTIONS.has(action) || !input.reason) throw new ValidationError("A supported incident action and reason are required");
    const incident = await this.client.incident.findUnique({ where: { id: incidentId } }); if (!incident || !["OPEN", "MITIGATING"].includes(incident.status)) throw new ValidationError("Incident controls require an active incident");
    let previousValue = {}; let newValue = {}; let targetType = "PLATFORM"; let targetId = input.targetId || null;
    if (actionFlag[action]) {
      const flag = await this.client.featureFlag.findUnique({ where: { key: actionFlag[action] } }); if (!flag) throw new NotFoundError("Feature flag");
      previousValue = { killSwitch: flag.killSwitch }; newValue = { killSwitch: true }; targetType = "FEATURE_FLAG"; targetId = flag.id;
      await this.client.featureFlag.update({ where: { id: flag.id }, data: { killSwitch: true } });
    } else if (action === "STOP_TENANT") {
      if (!targetId) throw new ValidationError("STOP_TENANT requires targetId"); const flag = await this.client.featureFlag.findUnique({ where: { key: "execution.enabled" } });
      previousValue = { enabled: true }; newValue = { enabled: false }; targetType = "ORGANIZATION";
      await this.client.featureFlagAssignment.create({ data: { id: nanoid(), flagId: flag.id, scopeType: "ORGANIZATION", organizationId: targetId, percentage: 100, enabled: false, reason: input.reason, createdBy: actor.subjectId, expiresAt: input.expiresAt ? validDate(input.expiresAt, "expiresAt") : null } });
    } else if (action === "REVOKE_RUNNER") {
      const runner = await this.client.runnerInstance.findUnique({ where: { id: targetId } }); if (!runner) throw new NotFoundError("Runner"); previousValue = { status: runner.status }; newValue = { status: "REVOKED" }; targetType = "RUNNER";
      await this.client.runnerInstance.update({ where: { id: targetId }, data: { status: "REVOKED", revokedAt: new Date() } }); await this.client.runnerCredential.updateMany({ where: { runnerId: targetId, revokedAt: null }, data: { revokedAt: new Date() } });
    } else if (action === "DISABLE_PROVIDER") {
      const provider = await this.client.aiProviderConfig.findUnique({ where: { id: targetId } }); if (!provider) throw new NotFoundError("Provider"); previousValue = { enabled: provider.enabled }; newValue = { enabled: false }; targetType = "AI_PROVIDER";
      await this.client.aiProviderConfig.update({ where: { id: targetId }, data: { enabled: false, circuitState: "OPEN" } });
    } else if (action === "SWITCH_REGION") {
      const migration = await this.client.regionMigrationJob.findUnique({ where: { id: input.migrationJobId } }); if (!migration || migration.status !== "READY_FOR_CUTOVER" || !migration.approvedBy) throw new ValidationError("An approved, validated region migration is required");
      const health = await this.client.regionalServiceHealth.findFirst({ where: { regionId: migration.toRegionId, service: "api", status: "HEALTHY", replicationLagMs: { lte: migration.replicationLagLimitMs } } }); if (!health) throw new ValidationError("Target region is unhealthy or replication lag exceeds policy");
      previousValue = { homeRegionId: migration.fromRegionId }; newValue = { homeRegionId: migration.toRegionId }; targetType = "REGION_ASSIGNMENT"; targetId = migration.organizationId;
      await this.client.tenantRegionAssignment.update({ where: { organizationId: migration.organizationId }, data: { homeRegionId: migration.toRegionId, migrationState: "STABLE", updatedBy: actor.subjectId } }); await this.client.regionMigrationJob.update({ where: { id: migration.id }, data: { status: "COMPLETED", completedAt: new Date() } });
    } else if (action === "SUSPEND_SUPPORT_ACCESS") {
      const where = targetId ? { organizationId: targetId, terminatedAt: null } : { terminatedAt: null }; const count = await this.client.supportSession.updateMany({ where, data: { terminatedAt: new Date(), terminationReason: `incident:${incidentId}` } }); previousValue = { activeSessions: count.count }; newValue = { activeSessions: 0 }; targetType = targetId ? "ORGANIZATION" : "SUPPORT";
    } else if (action === "ROTATE_PLATFORM_CREDENTIALS") {
      if (!/^secret:\/\//.test(input.rotationReference || "")) throw new ValidationError("Credential rotation requires a secret provider reference"); previousValue = { reference: "redacted" }; newValue = { rotationReference: input.rotationReference }; targetType = "PLATFORM_CREDENTIAL";
    }
    const control = await this.client.operationalControlAction.create({ data: { id: nanoid(), incidentId, actorId: actor.subjectId, action, targetType, targetId, reason: input.reason, previousValue, newValue, expiresAt: input.expiresAt ? validDate(input.expiresAt, "expiresAt") : null } });
    await this.client.incidentEvent.create({ data: { id: nanoid(), incidentId, type: "CONTROL_APPLIED", actorId: actor.subjectId, message: `${action} applied to ${targetType}`, payload: { controlId: control.id, targetId, reason: input.reason } } });
    return control;
  }
}

const OFFBOARDING_STEPS = ["SUSPEND_NEW_ACTIVITY", "EXPORT_DATA", "REVOKE_USERS_AND_SERVICE_ACCOUNTS", "REVOKE_RUNNERS", "REVOKE_SECRETS", "LEGAL_HOLD_CHECK", "RETENTION_WAIT", "DELETE_TENANT_DATA", "VERIFY_DELETION", "ISSUE_CERTIFICATE", "RETAIN_BILLING_AND_AUDIT", "CLOSE_SUBSCRIPTION"];

export class OffboardingWorkflowService {
  constructor(client) { this.client = client; }
  async approve(id, actor) { const job = await this.client.tenantOffboardingJob.findUnique({ where: { id } }); if (!job) throw new NotFoundError("Offboarding job"); if (job.status !== "PENDING_APPROVAL") throw new ValidationError("Offboarding job is not awaiting approval"); if (job.requestedBy === actor.subjectId) throw new AuthorizationError("Offboarding requires independent approval"); return this.client.tenantOffboardingJob.update({ where: { id }, data: { approvedBy: actor.subjectId, approvedAt: new Date(), status: "IN_PROGRESS", steps: OFFBOARDING_STEPS } }); }
  async advance(id, actor, input = {}) {
    const job = await this.client.tenantOffboardingJob.findUnique({ where: { id } }); if (!job) throw new NotFoundError("Offboarding job"); if (!job.approvedBy || !["IN_PROGRESS", "WAITING_RETENTION", "BLOCKED_LEGAL_HOLD"].includes(job.status)) throw new ValidationError("Approved offboarding is required");
    const step = OFFBOARDING_STEPS[job.currentStep]; if (!step) return job; const evidence = { ...(job.evidence || {}), [step]: { at: nowIso(), actorId: actor.subjectId } }; const data = { evidence, currentStep: job.currentStep + 1, status: "IN_PROGRESS" };
    if (step === "SUSPEND_NEW_ACTIVITY") { const flag = await this.client.featureFlag.findUnique({ where: { key: "execution.enabled" } }); await this.client.featureFlagAssignment.create({ data: { id: nanoid(), flagId: flag.id, scopeType: "ORGANIZATION", organizationId: job.organizationId, percentage: 100, enabled: false, reason: `offboarding:${job.id}`, createdBy: actor.subjectId } }); }
    if (step === "EXPORT_DATA") { if (job.exportRequested && !/^export:\/\//.test(input.exportReference || "")) throw new ValidationError("A provider export reference is required"); data.exportReference = input.exportReference || "export://not-requested"; evidence[step].reference = data.exportReference; }
    if (step === "REVOKE_USERS_AND_SERVICE_ACCOUNTS") { const tokens = await this.client.serviceAccountToken.updateMany({ where: { serviceAccount: { organizationId: job.organizationId }, revokedAt: null }, data: { revokedAt: new Date() } }); evidence[step].revokedTokens = tokens.count; }
    if (step === "REVOKE_RUNNERS") { const runners = await this.client.runnerInstance.updateMany({ where: { organizationId: job.organizationId, status: { not: "REVOKED" } }, data: { status: "REVOKED", revokedAt: new Date() } }); evidence[step].revokedRunners = runners.count; }
    if (step === "REVOKE_SECRETS") { const secrets = await this.client.secretReference.updateMany({ where: { organizationId: job.organizationId, status: "ACTIVE" }, data: { status: "REVOKED", revokedAt: new Date() } }); evidence[step].revokedSecretReferences = secrets.count; }
    if (step === "LEGAL_HOLD_CHECK") { const holds = await this.client.legalHold.count({ where: { organizationId: job.organizationId, status: "ACTIVE" } }); evidence[step].activeHolds = holds; if (holds) Object.assign(data, { status: "BLOCKED_LEGAL_HOLD", legalHoldBlocked: true, currentStep: job.currentStep }); }
    if (step === "RETENTION_WAIT" && job.deletionAfter > new Date()) Object.assign(data, { status: "WAITING_RETENTION", currentStep: job.currentStep });
    if (step === "DELETE_TENANT_DATA") { if (!input.confirmDestructive || !/^deletion:\/\//.test(input.deletionEvidenceReference || "")) throw new ValidationError("Explicit destructive confirmation and provider deletion evidence reference are required"); evidence[step].reference = input.deletionEvidenceReference; }
    if (step === "VERIFY_DELETION") { if (input.providerDeletionVerified !== true) throw new ValidationError("Provider deletion verification is required"); const [tokens, runners, secrets] = await Promise.all([this.client.serviceAccountToken.count({ where: { serviceAccount: { organizationId: job.organizationId }, revokedAt: null } }), this.client.runnerInstance.count({ where: { organizationId: job.organizationId, status: { not: "REVOKED" } } }), this.client.secretReference.count({ where: { organizationId: job.organizationId, status: "ACTIVE" } })]); if (tokens || runners || secrets) throw new ValidationError("Credential or runner deletion verification failed"); Object.assign(evidence[step], { providerDeletionVerified: true, activeTokens: tokens, activeRunners: runners, activeSecrets: secrets }); }
    if (step === "ISSUE_CERTIFICATE") { const manifest = { jobId: job.id, organizationIdHash: hash(job.organizationId), evidenceDigest: hash(evidence), method: "provider-deletion-plus-platform-verification", completedAt: nowIso() }; const certificate = await this.client.deletionCertificate.create({ data: { id: nanoid(), organizationId: job.organizationId, jobId: job.id, resourceType: "organization", resourceIdHash: manifest.organizationIdHash, method: manifest.method, result: "DELETED", manifest, digest: hash(manifest) } }); data.deletionCertificateId = certificate.id; evidence[step].certificateId = certificate.id; }
    if (step === "RETAIN_BILLING_AND_AUDIT") Object.assign(evidence[step], { billingRetained: true, auditRetained: true, legalBasis: input.retentionBasis || "contract-and-security-evidence" });
    if (step === "CLOSE_SUBSCRIPTION") { await this.client.subscription.update({ where: { organizationId: job.organizationId }, data: { status: "CANCELED", canceledAt: new Date() } }); Object.assign(data, { status: "COMPLETED", completedAt: new Date() }); }
    return this.client.tenantOffboardingJob.update({ where: { id: job.id }, data });
  }
}

const semver = (value) => String(value || "0.0.0").split(/[.-]/).slice(0, 3).map((part) => Number(part) || 0);
const compareVersions = (left, right) => { const a = semver(left), b = semver(right); for (let i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };

export class ApiLifecycleService {
  constructor(client) { this.client = client; }
  async create(actor, input) { if (!/^v\d+$/.test(input.apiVersion || "") || !input.releasedAt) throw new ValidationError("apiVersion and releasedAt are required"); return this.client.apiLifecyclePolicy.create({ data: { id: nanoid(), apiVersion: input.apiVersion, releasedAt: validDate(input.releasedAt, "releasedAt"), compatibilityWindowDays: input.compatibilityWindowDays || 180, minimumClientVersion: input.minimumClientVersion, sdkVersions: input.sdkVersions || {}, migrationGuide: input.migrationGuide, notification: { createdBy: actor.subjectId } } }); }
  async deprecate(id, actor, input) { const policy = await this.client.apiLifecyclePolicy.findUnique({ where: { id } }); if (!policy) throw new NotFoundError("API lifecycle policy"); const deprecatedAt = validDate(input.deprecatedAt || new Date(), "deprecatedAt"); const sunsetAt = validDate(input.sunsetAt, "sunsetAt"); if (sunsetAt < new Date(deprecatedAt.getTime() + policy.compatibilityWindowDays * 86400000)) throw new ValidationError("Sunset must preserve the compatibility window"); if (!input.replacementVersion || !input.migrationGuide) throw new ValidationError("replacementVersion and migrationGuide are required"); await this.client.customerNotification.create({ data: { id: nanoid(), type: "API_DEPRECATION", channel: "CONFIGURED", subject: `${policy.apiVersion} deprecation`, contentReference: input.migrationGuide, relatedType: "api_lifecycle", relatedId: policy.id, metadata: { replacementVersion: input.replacementVersion, sunsetAt: sunsetAt.toISOString(), createdBy: actor.subjectId } } }); return this.client.apiLifecyclePolicy.update({ where: { id }, data: { status: "DEPRECATED", deprecatedAt, sunsetAt, replacementVersion: input.replacementVersion, migrationGuide: input.migrationGuide, notification: { notifiedAt: nowIso(), notifiedBy: actor.subjectId } } }); }
  async validate(apiVersion, clientVersion, now = new Date()) { const policy = await this.client.apiLifecyclePolicy.findUnique({ where: { apiVersion } }); if (!policy) throw new NotFoundError("API version"); if (policy.sunsetAt && policy.sunsetAt <= now) throw new AppError("API version has reached sunset", { status: 410, code: "API_VERSION_SUNSET" }); if (policy.minimumClientVersion && compareVersions(clientVersion, policy.minimumClientVersion) < 0) throw new AppError("Client version is no longer supported", { status: 426, code: "CLIENT_UPGRADE_REQUIRED" }); await this.client.apiLifecyclePolicy.update({ where: { id: policy.id }, data: { usageCount: { increment: 1 } } }); return policy; }
}

export class CostManagementService {
  constructor(client) { this.client = client; }
  async record(input) { if (!input.category || !input.provider || !input.unit || !input.idempotencyKey || !Number.isFinite(Number(input.amount))) throw new ValidationError("category, provider, unit, amount, and idempotencyKey are required"); try { return await this.client.platformCostRecord.create({ data: { id: nanoid(), organizationId: input.organizationId, projectId: input.projectId, runId: input.runId, regionId: input.regionId, engine: input.engine, category: input.category, provider: input.provider, quantity: Number(input.quantity || 1), unit: input.unit, amount: Number(input.amount), currency: input.currency || "USD", idempotencyKey: input.idempotencyKey, dimensions: input.dimensions || {}, occurredAt: input.occurredAt ? validDate(input.occurredAt, "occurredAt") : new Date() } }); } catch (error) { if (error.code === "P2002") return this.client.platformCostRecord.findUnique({ where: { idempotencyKey: input.idempotencyKey } }); throw error; } }
  async aggregate(input) {
    const periodStart = validDate(input.periodStart, "periodStart"); const periodEnd = validDate(input.periodEnd, "periodEnd"); if (periodStart >= periodEnd) throw new ValidationError("Cost period is invalid");
    const where = { occurredAt: { gte: periodStart, lt: periodEnd }, ...(input.organizationId ? { organizationId: input.organizationId } : {}) }; const records = await this.client.platformCostRecord.findMany({ where, orderBy: [{ occurredAt: "asc" }, { id: "asc" }] });
    const dimensionType = input.dimensionType || "category"; const groups = new Map(); for (const item of records) { const key = dimensionType === "tenant" ? item.organizationId || "platform" : dimensionType === "region" ? item.regionId || "global" : dimensionType === "engine" ? item.engine || "shared" : item.category; const list = groups.get(key) || []; list.push(item); groups.set(key, list); }
    const results = []; for (const [dimensionKey, rows] of groups) { const cost = rows.reduce((sum, row) => sum + Number(row.amount), 0); const revenue = input.revenueByDimension?.[dimensionKey]; const marginEstimate = Number.isFinite(Number(revenue)) ? Number(revenue) - cost : null; const checksum = hash(rows.map((row) => [row.id, String(row.amount)])); const anomaly = Number(input.anomalyThreshold || Infinity) < cost; const budgetExceeded = Number(input.budget || Infinity) < cost; const scopeKey = input.organizationId || "platform"; const value = await this.client.costAggregate.upsert({ where: { scopeKey_periodStart_periodEnd_dimensionType_dimensionKey: { scopeKey, periodStart, periodEnd, dimensionType, dimensionKey } }, create: { id: nanoid(), scopeKey, organizationId: input.organizationId || null, periodStart, periodEnd, dimensionType, dimensionKey, cost, revenue: Number.isFinite(Number(revenue)) ? Number(revenue) : null, marginEstimate, anomaly, budgetExceeded, sourceCount: rows.length, checksum }, update: { cost, revenue: Number.isFinite(Number(revenue)) ? Number(revenue) : null, marginEstimate, anomaly, budgetExceeded, sourceCount: rows.length, checksum, calculatedAt: new Date() } }); results.push(value); }
    return results;
  }
}

export class CapacityPlanningService {
  constructor(client) { this.client = client; }
  async forecast(input) { if (!input.service || !input.regionId || !input.resource || !(Number(input.currentCapacity) > 0) || !Number.isFinite(Number(input.currentUsage)) || !Number.isFinite(Number(input.growthPerDay))) throw new ValidationError("service, regionId, resource, capacity, usage, and growthPerDay are required"); const horizonDays = Math.min(Math.max(Number(input.horizonDays || 90), 1), 365); const forecastUsage = Number(input.currentUsage) + Number(input.growthPerDay) * horizonDays; const upperBound = Number(input.currentCapacity) * Number(input.maxUtilization || 0.8); const recommendation = forecastUsage > upperBound ? `Scale ${input.resource} before ${new Date(Date.now() + horizonDays * 86400000).toISOString().slice(0, 10)}` : "Capacity remains within configured headroom"; return this.client.capacityForecast.create({ data: { id: nanoid(), service: input.service, regionId: input.regionId, resource: input.resource, currentUsage: Number(input.currentUsage), currentCapacity: Number(input.currentCapacity), forecastUsage, forecastAt: new Date(Date.now() + horizonDays * 86400000), upperBound, recommendation } }); }
}
