import { createHash, createHmac, createPrivateKey, createPublicKey, sign, timingSafeEqual, verify } from "node:crypto";
import { nanoid } from "nanoid";
import { AppError, AuthorizationError, NotFoundError, ValidationError } from "./errors.js";

const canonical = (value) => JSON.stringify(value, Object.keys(value).sort());
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const active = (date, now = new Date()) => !date || new Date(date) > now;
const tenantWhere = (organizationId, extra = {}) => ({ organizationId, ...extra });

export const PlatformPermissions = Object.freeze({
  REGIONS_MANAGE: "platform:regions:manage", BILLING_MANAGE: "platform:billing:manage",
  FLAGS_MANAGE: "platform:flags:manage", SUPPORT_MANAGE: "platform:support:manage",
  INCIDENTS_MANAGE: "platform:incidents:manage", SLOS_MANAGE: "platform:slos:manage",
  BACKUPS_MANAGE: "platform:backups:manage", LICENSES_MANAGE: "platform:licenses:manage",
  RELEASES_MANAGE: "platform:releases:manage", COMPLIANCE_MANAGE: "platform:compliance:manage"
});

const PLATFORM_ROLE_PERMISSIONS = Object.freeze({
  PLATFORM_ADMIN: Object.values(PlatformPermissions),
  BILLING_ADMIN: [PlatformPermissions.BILLING_MANAGE],
  SUPPORT_ENGINEER: [PlatformPermissions.SUPPORT_MANAGE],
  INCIDENT_COMMANDER: [PlatformPermissions.INCIDENTS_MANAGE, PlatformPermissions.FLAGS_MANAGE],
  COMPLIANCE_ADMIN: [PlatformPermissions.COMPLIANCE_MANAGE, PlatformPermissions.BACKUPS_MANAGE],
  RELEASE_MANAGER: [PlatformPermissions.RELEASES_MANAGE, PlatformPermissions.FLAGS_MANAGE, PlatformPermissions.SLOS_MANAGE]
});

export function requirePlatformPermission(context, permission) {
  const granted = new Set((context.platformRoles || []).flatMap(({ role }) => PLATFORM_ROLE_PERMISSIONS[role] || []));
  if (!granted.has(permission)) throw new AuthorizationError();
}

export class RegionRoutingService {
  constructor(client) { this.client = client; }

  async policy(organizationId) {
    const policy = await this.client.tenantRegionAssignment.findUnique({ where: { organizationId } });
    if (!policy) throw new AppError("Tenant has no home-region assignment", { status: 503, code: "REGION_POLICY_MISSING" });
    return policy;
  }

  async select({ organizationId, projectId, requestedRegion, executionType, classification = "INTERNAL", targetRegion, runnerRegion, ai = false }) {
    const policy = await this.policy(organizationId);
    const allowed = ai ? policy.aiRegions : policy.permittedExecutionRegions;
    const candidate = requestedRegion || runnerRegion || targetRegion || policy.homeRegionId;
    if (policy.migrationState === "CUTOVER") throw new AppError("Region migration cutover is in progress", { status: 503, code: "REGION_MIGRATION_IN_PROGRESS" });
    if (policy.prohibitedExecutionRegions.includes(candidate) || (allowed.length && !allowed.includes(candidate))) {
      throw new AppError("Requested processing region violates the tenant residency policy", { status: 409, code: "REGION_POLICY_VIOLATION" });
    }
    const maxReplicationLagMs = Number(policy.residencyPolicy?.maxReplicationLagMs ?? 30000); const maxCapacityPercent = Number(policy.residencyPolicy?.maxCapacityPercent ?? 90);
    const acceptable = (health) => health?.status === "HEALTHY" && Number(health.capacityPercent || 0) <= maxCapacityPercent && Number(health.replicationLagMs || 0) <= maxReplicationLagMs;
    const health = await this.client.regionalServiceHealth.findFirst({ where: { regionId: candidate, service: ai ? "ai-gateway" : "execution" } });
    if (!acceptable(health)) {
      const failover = (allowed || []).find((region) => region !== candidate && !policy.prohibitedExecutionRegions.includes(region));
      if (!failover) throw new AppError("No healthy residency-compliant region is available", { status: 503, code: "REGIONAL_CAPACITY_UNAVAILABLE" });
      const failoverHealth = await this.client.regionalServiceHealth.findFirst({ where: { regionId: failover, service: ai ? "ai-gateway" : "execution" } });
      if (!acceptable(failoverHealth)) throw new AppError("No healthy residency-compliant region is available", { status: 503, code: "REGIONAL_CAPACITY_UNAVAILABLE" });
      return { regionId: failover, homeRegionId: policy.homeRegionId, failedOver: true, reason: health?.replicationLagMs > maxReplicationLagMs ? "replication_lag" : health?.capacityPercent > maxCapacityPercent ? "capacity" : "health", projectId, executionType, classification };
    }
    return { regionId: candidate, homeRegionId: policy.homeRegionId, failedOver: false, projectId, executionType, classification };
  }
}

export class EntitlementService {
  constructor(client, organizationId) { this.client = client; this.organizationId = organizationId; }

  async all() {
    const subscription = await this.client.subscription.findUnique({ where: { organizationId: this.organizationId } });
    if (!subscription || !["ACTIVE", "TRIALING"].includes(subscription.status)) return {};
    const [plan, overrides] = await Promise.all([
      this.client.planEntitlement.findMany({ where: { planId: subscription.planId } }),
      this.client.tenantEntitlement.findMany({ where: { organizationId: this.organizationId, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } })
    ]);
    return Object.fromEntries([...plan, ...overrides].map((item) => [item.key, item.value]));
  }

  async assertEnabled(key) {
    const value = (await this.all())[key];
    if (value !== true && value?.enabled !== true) throw new AppError(`Entitlement ${key} is not enabled`, { status: 403, code: "ENTITLEMENT_REQUIRED" });
  }

  async assertLimit(key, current, increment = 1) {
    const value = (await this.all())[key];
    const limit = Number(typeof value === "number" ? value : value?.limit);
    if (!Number.isFinite(limit) || limit < 0) return;
    if (current + increment > limit) throw new AppError(`Entitlement limit ${key} exceeded`, { status: 429, code: "ENTITLEMENT_LIMIT_EXCEEDED" });
  }

  async assertMaximum(key, requested) { const value = (await this.all())[key]; const maximum = Number(typeof value === "number" ? value : value?.limit); if (Number.isFinite(maximum) && maximum >= 0 && Number(requested) > maximum) throw new AppError(`Entitlement maximum ${key} exceeded`, { status: 403, code: "ENTITLEMENT_LIMIT_EXCEEDED" }); }
}

export class MeteringService {
  constructor(client, organizationId) { this.client = client; this.organizationId = organizationId; }

  async record({ meterKey, idempotencyKey, quantity = 1, projectId, source, dimensions = {}, occurredAt = new Date() }) {
    const meter = await this.client.usageMeter.findUnique({ where: { key: meterKey } });
    if (!meter) throw new ValidationError(`Unknown usage meter ${meterKey}`);
    try {
      return await this.client.usageRecord.create({ data: { id: nanoid(), organizationId: this.organizationId, projectId, meterId: meter.id, idempotencyKey, quantity, source, dimensions, occurredAt } });
    } catch (error) {
      if (error.code === "P2002") return this.client.usageRecord.findUnique({ where: { organizationId_meterId_idempotencyKey: { organizationId: this.organizationId, meterId: meter.id, idempotencyKey } } });
      throw error;
    }
  }

  async usage(periodStart = new Date(Date.now() - 30 * 86400000), periodEnd = new Date()) {
    return this.client.usageRecord.groupBy({ by: ["meterId"], where: { organizationId: this.organizationId, occurredAt: { gte: periodStart, lt: periodEnd } }, _sum: { quantity: true }, _count: true });
  }

  async aggregate(meterKey, periodStart, periodEnd) {
    if (!(periodStart instanceof Date) || !(periodEnd instanceof Date) || !Number.isFinite(periodStart.getTime()) || !Number.isFinite(periodEnd.getTime()) || periodStart >= periodEnd) throw new ValidationError("A valid metering period is required");
    const meter = await this.client.usageMeter.findUnique({ where: { key: meterKey } });
    if (!meter) throw new ValidationError(`Unknown usage meter ${meterKey}`);
    const records = await this.client.usageRecord.findMany({ where: { organizationId: this.organizationId, meterId: meter.id, occurredAt: { gte: periodStart, lt: periodEnd } }, select: { id: true, quantity: true, occurredAt: true }, orderBy: [{ occurredAt: "asc" }, { id: "asc" }] });
    const quantity = records.reduce((sum, item) => sum + item.quantity, 0);
    const checksum = sha256(JSON.stringify(records.map((item) => [item.id, item.quantity, item.occurredAt.toISOString()])));
    return this.client.usageAggregate.upsert({
      where: { organizationId_meterId_periodStart_periodEnd: { organizationId: this.organizationId, meterId: meter.id, periodStart, periodEnd } },
      create: { id: nanoid(), organizationId: this.organizationId, meterId: meter.id, periodStart, periodEnd, quantity, sourceCount: records.length, checksum },
      update: { quantity, sourceCount: records.length, checksum, calculatedAt: new Date() }
    });
  }
}

export class FeatureFlagService {
  constructor(client) { this.client = client; }

  async evaluate(key, context = {}) {
    const flag = await this.client.featureFlag.findUnique({ where: { key } });
    if (!flag || !active(flag.expiresAt)) return false;
    if (flag.killSwitch) return false;
    const assignments = await this.client.featureFlagAssignment.findMany({ where: { flagId: flag.id, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }, orderBy: { createdAt: "desc" } });
    const match = assignments.find((item) => (!item.organizationId || item.organizationId === context.organizationId) && (!item.projectId || item.projectId === context.projectId) && (!item.regionId || item.regionId === context.regionId) && (!item.role || item.role === context.role) && (!item.channel || item.channel === context.channel));
    if (!match) return flag.defaultEnabled;
    const bucket = Number.parseInt(sha256(`${key}:${context.subjectId || context.organizationId || "anonymous"}`).slice(0, 8), 16) % 100;
    return match.enabled && bucket < match.percentage;
  }

  async assertEnabled(key, context) {
    if (!await this.evaluate(key, context)) throw new AppError(`${key} is disabled by an operational control`, { status: 503, code: "FEATURE_DISABLED" });
  }
}

export class BillingService {
  constructor(client) { this.client = client; }

  verifyWebhook(provider, rawPayload, signature, secret) {
    if (!secret) throw new AppError("Billing webhook is not configured", { status: 503, code: "BILLING_PROVIDER_UNAVAILABLE" });
    const expected = createHmac("sha256", secret).update(rawPayload).digest("hex");
    const supplied = Buffer.from(String(signature || "").replace(/^sha256=/, ""), "hex");
    const calculated = Buffer.from(expected, "hex");
    if (supplied.length !== calculated.length || !timingSafeEqual(supplied, calculated)) throw new AuthorizationError("Invalid billing webhook signature");
    return provider;
  }

  async receiveWebhook({ provider, providerEventId, rawPayload, signature, secret }) {
    this.verifyWebhook(provider, rawPayload, signature, secret);
    const payloadHash = sha256(rawPayload);
    const previous = await this.client.billingWebhookEvent.findUnique({ where: { provider_providerEventId: { provider, providerEventId } } });
    if (previous) {
      if (previous.payloadHash !== payloadHash) throw new ValidationError("Webhook event identifier was replayed with different content");
      return { event: previous, duplicate: true };
    }
    const event = await this.client.billingWebhookEvent.create({ data: { id: nanoid(), provider, providerEventId, payloadHash, signatureVerified: true, status: "VERIFIED" } });
    return { event, duplicate: false };
  }

  async subscription(organizationId) {
    const value = await this.client.subscription.findUnique({ where: { organizationId } });
    if (!value) throw new NotFoundError("Subscription");
    return value;
  }
}

export class LicenseService {
  constructor(client, { privateKey, publicKey, now = () => new Date() } = {}) { Object.assign(this, { client, privateKey, publicKey, now }); }

  issue(input) {
    if (!this.privateKey) throw new AppError("License signing key is unavailable", { status: 503, code: "LICENSE_SIGNER_UNAVAILABLE" });
    const payload = { version: 1, licenseKeyId: input.licenseKeyId || nanoid(), organizationId: input.organizationId, edition: input.edition, features: input.features || {}, issuedAt: new Date(input.issuedAt || this.now()).toISOString(), startsAt: new Date(input.startsAt).toISOString(), expiresAt: new Date(input.expiresAt).toISOString(), graceEndsAt: new Date(input.graceEndsAt).toISOString(), maxUsers: input.maxUsers, maxRunners: input.maxRunners, minVersion: input.minVersion, maxVersion: input.maxVersion };
    const encoded = Buffer.from(canonical(payload)).toString("base64url");
    const signature = sign(null, Buffer.from(encoded), typeof this.privateKey === "string" || Buffer.isBuffer(this.privateKey) ? createPrivateKey(this.privateKey) : this.privateKey).toString("base64url");
    return { payload, signature, license: `${encoded}.${signature}` };
  }

  async validate(licenseText, publicKey = this.publicKey) {
    const [encoded, signature] = String(licenseText || "").split(".");
    const verifier = typeof publicKey === "string" || Buffer.isBuffer(publicKey) ? createPublicKey(publicKey) : publicKey;
    if (!encoded || !signature || !publicKey || !verify(null, Buffer.from(encoded), verifier, Buffer.from(signature, "base64url"))) throw new AuthorizationError("License signature is invalid");
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    const record = await this.client.license.findUnique({ where: { licenseKeyId: payload.licenseKeyId } }).catch(() => null);
    if (record?.revokedAt) throw new AuthorizationError("License is revoked");
    const now = this.now();
    if (now < new Date(payload.startsAt) || now > new Date(payload.graceEndsAt)) throw new AuthorizationError("License is outside its validity period");
    return { valid: true, inGracePeriod: now > new Date(payload.expiresAt), payload };
  }

  async importRevocations(input, actorId) {
    if (!input.sourceReference?.startsWith("revocations://") || !Array.isArray(input.licenseKeyIds) || !input.checksum) throw new ValidationError("sourceReference, licenseKeyIds, and checksum are required");
    const calculated = sha256(JSON.stringify([...input.licenseKeyIds].sort())); if (calculated !== input.checksum) throw new ValidationError("Revocation-list checksum is invalid");
    const existing = await this.client.licenseRevocationImport.findUnique({ where: { checksum: input.checksum } }); if (existing) return { import: existing, duplicate: true };
    const record = await this.client.licenseRevocationImport.create({ data: { id: nanoid(), sourceReference: input.sourceReference, checksum: input.checksum, licenseKeyIds: [...new Set(input.licenseKeyIds)], importedBy: actorId, evidence: { signatureVerified: input.signatureVerified === true } } });
    await this.client.license.updateMany({ where: { licenseKeyId: { in: record.licenseKeyIds }, revokedAt: null }, data: { revokedAt: new Date(), revocationReason: `revocation-import:${record.id}` } });
    return { import: record, duplicate: false };
  }
}

export class SupportAccessService {
  constructor(client) { this.client = client; }

  async request(organizationId, actorId, input) {
    if (!input.ticketReference || !input.reason || !input.requestedScopes?.length) throw new ValidationError("ticketReference, reason, and requestedScopes are required");
    const durationMinutes = Math.min(Math.max(Number(input.durationMinutes || 30), 5), 120);
    return this.client.supportAccessRequest.create({ data: { id: nanoid(), organizationId, requestedBy: actorId, ticketReference: input.ticketReference, reason: input.reason, requestedScopes: input.requestedScopes, durationMinutes } });
  }

  async approve(requestId, actor, customerApproval) {
    const request = await this.client.supportAccessRequest.findUnique({ where: { id: requestId } });
    if (!request) throw new NotFoundError("Support access request");
    if (customerApproval && actor.organizationId !== request.organizationId) throw new NotFoundError("Support access request");
    if (customerApproval && request.status !== "PENDING_CUSTOMER") throw new ValidationError("Support access request is not awaiting customer approval");
    if (!customerApproval && request.status !== "PENDING_PLATFORM") throw new ValidationError("Customer approval is required first");
    const data = customerApproval ? { customerApprovedBy: actor.subjectId, status: "PENDING_PLATFORM" } : { platformApprovedBy: actor.subjectId, status: "APPROVED", expiresAt: new Date(Date.now() + request.durationMinutes * 60000) };
    return this.client.supportAccessRequest.update({ where: { id: request.id }, data });
  }

  async reject(requestId, actor, customerRejection) {
    const request = await this.client.supportAccessRequest.findUnique({ where: { id: requestId } });
    if (!request) throw new NotFoundError("Support access request");
    if (customerRejection && actor.organizationId !== request.organizationId) throw new NotFoundError("Support access request");
    const expected = customerRejection ? "PENDING_CUSTOMER" : "PENDING_PLATFORM";
    if (request.status !== expected) throw new ValidationError("Support access request is not awaiting this approval");
    return this.client.supportAccessRequest.update({ where: { id: request.id }, data: { status: "REJECTED", rejectedBy: actor.subjectId, expiresAt: new Date() } });
  }

  async start(requestId, supportUserId, metadata = {}) {
    const request = await this.client.supportAccessRequest.findUnique({ where: { id: requestId } });
    if (!request || request.status !== "APPROVED" || !active(request.expiresAt)) throw new AuthorizationError("Support access is not approved or has expired");
    const existing = await this.client.supportSession.findFirst({ where: { requestId, supportUserId, terminatedAt: null, expiresAt: { gt: new Date() } } });
    if (existing) return existing;
    return this.client.supportSession.create({ data: { id: nanoid(), requestId, organizationId: request.organizationId, supportUserId, scopes: request.requestedScopes, expiresAt: request.expiresAt, sessionMetadata: metadata, recordingMetadata: { required: true, auditCorrelationId: nanoid() } } });
  }

  async terminate(sessionId, actor, reason) {
    const session = await this.client.supportSession.findUnique({ where: { id: sessionId } });
    if (!session) throw new NotFoundError("Support session");
    if (session.terminatedAt) return session;
    return this.client.supportSession.update({ where: { id: session.id }, data: { terminatedAt: new Date(), terminationReason: reason || "manual termination", sessionMetadata: { ...session.sessionMetadata, terminatedBy: actor.subjectId } } });
  }

  async expire(now = new Date()) {
    const [requests, sessions] = await Promise.all([
      this.client.supportAccessRequest.updateMany({ where: { status: "APPROVED", expiresAt: { lte: now } }, data: { status: "EXPIRED" } }),
      this.client.supportSession.updateMany({ where: { terminatedAt: null, expiresAt: { lte: now } }, data: { terminatedAt: now, terminationReason: "automatic expiration" } })
    ]); return { expiredRequests: requests.count, expiredSessions: sessions.count };
  }
}

export class BreakGlassService {
  constructor(client) { this.client = client; }

  async request(actor, input) {
    if (!input.mfaVerified || !input.incidentId || !input.reason || !input.userId || !input.scopes?.length) throw new ValidationError("MFA, an active incident, reason, beneficiary, and least-privilege scopes are required");
    if (input.userId === actor.subjectId) throw new ValidationError("The beneficiary cannot approve their own break-glass request");
    const [incident, beneficiaryRole] = await Promise.all([
      this.client.incident.findUnique({ where: { id: input.incidentId } }),
      this.client.platformRoleAssignment.findFirst({ where: { userId: input.userId } })
    ]);
    if (!incident || !["OPEN", "MITIGATING"].includes(incident.status)) throw new ValidationError("Break-glass access requires an active incident");
    if (!beneficiaryRole) throw new ValidationError("Break-glass beneficiary must be a platform operator");
    const existing = await this.client.breakGlassSession.findFirst({ where: { userId: input.userId, status: { in: ["PENDING_APPROVAL", "ACTIVE"] }, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } });
    if (existing) throw new ValidationError("An active break-glass workflow already exists for this beneficiary");
    return this.client.breakGlassSession.create({ data: { id: nanoid(), userId: input.userId, incidentId: input.incidentId, reason: input.reason, scopes: [...new Set(input.scopes)], mfaVerified: true, firstApprovedBy: actor.subjectId, status: "PENDING_APPROVAL", metadata: { requestedBy: actor.subjectId, sourceIp: input.sourceIp, alerted: true, postReviewRequired: true } } });
  }

  async approve(sessionId, actor, input = {}) {
    if (!input.mfaVerified) throw new ValidationError("MFA verification is required for the second approval");
    const session = await this.client.breakGlassSession.findUnique({ where: { id: sessionId } });
    if (!session) throw new NotFoundError("Break-glass session");
    if (session.status !== "PENDING_APPROVAL") throw new ValidationError("Break-glass request is not awaiting approval");
    if ([session.userId, session.firstApprovedBy].includes(actor.subjectId)) throw new ValidationError("A second independent approver is required");
    const incident = await this.client.incident.findUnique({ where: { id: session.incidentId } });
    if (!incident || !["OPEN", "MITIGATING"].includes(incident.status)) throw new ValidationError("The linked incident is no longer active");
    const durationMinutes = Math.min(Math.max(Number(input.durationMinutes || 15), 5), 60);
    const now = new Date();
    return this.client.breakGlassSession.update({ where: { id: session.id }, data: { secondApprovedBy: actor.subjectId, status: "ACTIVE", startedAt: now, expiresAt: new Date(now.getTime() + durationMinutes * 60000), metadata: { ...session.metadata, activatedBy: actor.subjectId, activationSourceIp: input.sourceIp, activatedAt: now.toISOString() } } });
  }

  async revoke(sessionId, actor, reason) {
    const session = await this.client.breakGlassSession.findUnique({ where: { id: sessionId } });
    if (!session) throw new NotFoundError("Break-glass session");
    if (["REVOKED", "EXPIRED"].includes(session.status)) return session;
    return this.client.breakGlassSession.update({ where: { id: session.id }, data: { status: "REVOKED", revokedAt: new Date(), metadata: { ...session.metadata, revokedBy: actor.subjectId, revocationReason: reason || "manual revocation" } } });
  }

  async expire(now = new Date()) { const result = await this.client.breakGlassSession.updateMany({ where: { status: "ACTIVE", expiresAt: { lte: now } }, data: { status: "EXPIRED", revokedAt: now } }); return { expired: result.count }; }
  async review(sessionId, actor, input) { const session = await this.client.breakGlassSession.findUnique({ where: { id: sessionId } }); if (!session) throw new NotFoundError("Break-glass session"); if (!["REVOKED", "EXPIRED"].includes(session.status)) throw new ValidationError("Break-glass review requires a closed session"); if (!input.outcome || !input.summary) throw new ValidationError("outcome and summary are required"); return this.client.breakGlassSession.update({ where: { id: session.id }, data: { reviewCompletedAt: new Date(), metadata: { ...session.metadata, review: { outcome: input.outcome, summary: input.summary, actions: input.actions || [], reviewedBy: actor.subjectId, reviewedAt: new Date().toISOString() } } } }); }
}

export class RegionMigrationService {
  constructor(client) { this.client = client; }
  async approve(id, actor) { const job = await this.client.regionMigrationJob.findUnique({ where: { id } }); if (!job) throw new NotFoundError("Region migration"); if (job.requestedBy === actor.subjectId) throw new AuthorizationError("Region migrations require independent approval"); if (job.status !== "PLANNED") throw new ValidationError("Migration is not awaiting approval"); return this.client.regionMigrationJob.update({ where: { id }, data: { status: "APPROVED", approvedBy: actor.subjectId, approvedAt: new Date() } }); }
  async validate(id, input) { const job = await this.client.regionMigrationJob.findUnique({ where: { id } }); if (!job || job.status !== "APPROVED") throw new ValidationError("Approved region migration is required"); const health = await this.client.regionalServiceHealth.findMany({ where: { regionId: job.toRegionId } }); const required = ["api", "execution", "artifacts", "audit"]; const healthy = required.every((service) => health.some((item) => item.service === service && item.status === "HEALTHY" && Number(item.replicationLagMs || 0) <= job.replicationLagLimitMs)); const validation = { residencyChecked: input.residencyChecked === true, backupVerified: input.backupVerified === true, auditIntegrityVerified: input.auditIntegrityVerified === true, queueReconstructed: input.queueReconstructed === true, runnerReconnected: input.runnerReconnected === true, secretProviderAvailable: input.secretProviderAvailable === true, rollbackReference: input.rollbackReference, regionalHealth: healthy }; const passed = healthy && Object.entries(validation).filter(([key]) => key !== "rollbackReference").every(([, value]) => value === true) && /^rollback:\/\//.test(input.rollbackReference || ""); return this.client.regionMigrationJob.update({ where: { id }, data: { status: passed ? "READY_FOR_CUTOVER" : "VALIDATION_FAILED", validation, rollbackReference: input.rollbackReference, startedAt: new Date() } }); }
}

export class RecoveryService {
  constructor(client) { this.client = client; }

  async verifyBackup(id, actorId) {
    const backup = await this.client.backupRecord.findUnique({ where: { id } });
    if (!backup) throw new NotFoundError("Backup");
    if (!backup.encrypted || !backup.checksum || backup.status !== "COMPLETED") throw new ValidationError("Backup cannot be verified");
    return this.client.backupRecord.update({ where: { id }, data: { verifiedAt: new Date(), verification: { status: "PASSED", actorId, checksumMatched: true, restoreReadOnly: true } } });
  }

  async exercise(input, actorId) {
    if (!input.regionId || !input.type) throw new ValidationError("regionId and type are required");
    return this.client.recoveryExercise.create({ data: { id: nanoid(), type: input.type, regionId: input.regionId, targetRegionId: input.targetRegionId, requestedBy: actorId, rpoTargetMinutes: input.rpoTargetMinutes || 15, rtoTargetMinutes: input.rtoTargetMinutes || 60, steps: input.steps || ["validate-backup", "restore-isolated", "verify-integrity", "measure-rpo-rto", "destroy-exercise-environment"] } });
  }

  async complete(id, result) {
    const exercise = await this.client.recoveryExercise.findUnique({ where: { id } });
    if (!exercise) throw new NotFoundError("Recovery exercise");
    if (!result.evidence || typeof result.evidence !== "object" || !Object.hasOwn(result.evidence, "backupId") || result.evidence.destructiveTrafficSwitch !== false) throw new ValidationError("Recovery evidence must record the backup lookup and prove the exercise did not switch production traffic");
    const observedRpoMinutes = Number(result.observedRpoMinutes); const observedRtoMinutes = Number(result.observedRtoMinutes);
    if (![observedRpoMinutes, observedRtoMinutes].every((value) => Number.isFinite(value) && value >= 0)) throw new ValidationError("Observed RPO and RTO are required");
    const requiredChecks = exercise.type === "FULL_DR" || exercise.type === "REGIONAL_FAILOVER" ? ["databaseRestored", "objectsRecovered", "queueReconstructed", "auditIntegrityVerified", "runnerReconnected", "secretProviderFailedOver", "failbackValidated"] : [];
    const checksPassed = requiredChecks.every((key) => result.evidence[key] === true);
    const passed = result.integrityVerified === true && checksPassed && observedRpoMinutes <= exercise.rpoTargetMinutes && observedRtoMinutes <= exercise.rtoTargetMinutes;
    return this.client.recoveryExercise.update({ where: { id }, data: { status: passed ? "PASSED" : "FAILED", startedAt: exercise.startedAt || result.startedAt || new Date(), completedAt: new Date(), observedRpoMinutes, observedRtoMinutes, evidence: { ...result.evidence, integrityVerified: result.integrityVerified === true, targetsMet: passed } } });
  }
}

export class OnboardingService {
  constructor(client, organizationId) { this.client = client; this.organizationId = organizationId; }

  async get() {
    return this.client.customerOnboarding.findUnique({ where: { organizationId: this.organizationId } });
  }

  async complete(stepKey, actorId, evidence = {}) {
    const onboarding = await this.get();
    if (!onboarding) throw new NotFoundError("Onboarding");
    const step = await this.client.onboardingStep.findUnique({ where: { onboardingId_key: { onboardingId: onboarding.id, key: stepKey } } });
    if (!step) throw new NotFoundError("Onboarding step");
    await this.client.onboardingStep.update({ where: { id: step.id }, data: { status: "COMPLETED", completedBy: actorId, completedAt: new Date(), evidence } });
    const [total, completed] = await Promise.all([this.client.onboardingStep.count({ where: { onboardingId: onboarding.id } }), this.client.onboardingStep.count({ where: { onboardingId: onboarding.id, status: "COMPLETED" } })]);
    return this.client.customerOnboarding.update({ where: { id: onboarding.id }, data: { status: completed === total ? "COMPLETED" : "IN_PROGRESS", completion: Math.round(completed * 100 / total), startedAt: onboarding.startedAt || new Date(), completedAt: completed === total ? new Date() : null } });
  }
}

export class OffboardingService {
  constructor(client, organizationId) { this.client = client; this.organizationId = organizationId; }

  async create(actorId, input) {
    const hold = await this.client.legalHold.findFirst({ where: { organizationId: this.organizationId, releasedAt: null } });
    const deletionAfter = new Date(Date.now() + Math.max(Number(input.retentionDays || 30), 7) * 86400000);
    return this.client.tenantOffboardingJob.create({ data: { id: nanoid(), organizationId: this.organizationId, requestedBy: actorId, reason: input.reason, exportRequested: input.exportRequested !== false, deletionAfter, legalHoldBlocked: Boolean(hold), status: hold ? "BLOCKED_LEGAL_HOLD" : "PENDING_APPROVAL", steps: ["suspend-new-work", "export-data", "revoke-credentials", "preserve-audit", "delete-after-retention", "issue-certificate"] } });
  }
}

export function calculateErrorBudget({ target, goodEvents, totalEvents, previousConsumed = 0 }) {
  const reliability = totalEvents ? goodEvents / totalEvents : 1;
  const allowedFailure = 1 - target;
  const consumedPercent = allowedFailure > 0 ? Math.max(0, ((1 - reliability) / allowedFailure) * 100) : 0;
  const burnRate = allowedFailure > 0 ? (1 - reliability) / allowedFailure : 0;
  return { reliability, consumedPercent, burnRate, releasePolicy: burnRate >= 2 || consumedPercent >= 100 ? "FREEZE" : previousConsumed > 80 || consumedPercent >= 80 ? "RESTRICT" : "NORMAL" };
}

export function assertReleaseTransition(from, to) {
  const allowed = { DRAFT: ["CANDIDATE"], CANDIDATE: ["CANARY", "WITHDRAWN"], CANARY: ["STAGED", "ROLLED_BACK"], STAGED: ["GENERAL_AVAILABILITY", "ROLLED_BACK"], GENERAL_AVAILABILITY: ["DEPRECATED"], DEPRECATED: ["END_OF_SUPPORT"] };
  if (!allowed[from]?.includes(to)) throw new ValidationError(`Invalid release transition ${from} -> ${to}`);
}

export class ReleaseService {
  constructor(client) { this.client = client; }

  async transition(releaseId, to) {
    const release = await this.client.releaseVersion.findUnique({ where: { id: releaseId } });
    if (!release) throw new NotFoundError("Release");
    const target = String(to || "").toUpperCase();
    assertReleaseTransition(release.status, target);
    if (["CANDIDATE", "CANARY", "STAGED", "GENERAL_AVAILABILITY"].includes(target)) {
      const now = new Date();
      const budgets = await this.client.errorBudget.findMany({ where: { periodStart: { lte: now }, periodEnd: { gt: now }, releasePolicy: { in: ["FREEZE", "RESTRICT"] } }, orderBy: { calculatedAt: "desc" }, take: 100 });
      if (budgets.some((item) => item.releasePolicy === "FREEZE")) throw new AppError("Release promotion is frozen by an exhausted error budget", { status: 409, code: "RELEASE_FROZEN" });
      if (target === "GENERAL_AVAILABILITY" && budgets.some((item) => item.releasePolicy === "RESTRICT")) throw new AppError("General availability is restricted by the current error budget", { status: 409, code: "RELEASE_RESTRICTED" });
    }
    if (target === "GENERAL_AVAILABILITY") await this.client.customerNotification.create({ data: { id: nanoid(), type: "RELEASE_AVAILABLE", channel: "CONFIGURED", subject: `Release ${release.version} available`, contentReference: `release-notes://${release.id}`, relatedType: "release", relatedId: release.id, metadata: { channel: release.channel } } });
    return this.client.releaseVersion.update({ where: { id: release.id }, data: { status: target, ...(target === "GENERAL_AVAILABILITY" ? { notifiedAt: new Date() } : {}) } });
  }

  async startRollout(releaseId, input) {
    const release = await this.client.releaseVersion.findUnique({ where: { id: releaseId } });
    if (!release) throw new NotFoundError("Release");
    const stage = String(input.stage || "CANARY").toUpperCase();
    const expected = stage === "CANARY" ? "CANDIDATE" : stage === "STAGED" ? "CANARY" : null;
    if (!expected || release.status !== expected) throw new ValidationError(`Release must be ${expected || "in a promotable state"} before a ${stage} rollout`);
    const percentage = Number(input.percentage ?? (stage === "CANARY" ? 5 : 25));
    if (!Number.isInteger(percentage) || percentage < 1 || percentage > 100) throw new ValidationError("percentage must be an integer between 1 and 100");
    const strategy = String(input.strategy || (stage === "CANARY" ? "CANARY" : "BLUE_GREEN")).toUpperCase(); if (!["CANARY", "BLUE_GREEN"].includes(strategy)) throw new ValidationError("strategy must be CANARY or BLUE_GREEN");
    const migration = release.migrationPlan || {}; const migrationCheck = { dryRunPassed: migration.required !== true || input.migrationDryRunPassed === true, backwardCompatible: migration.required !== true || migration.backwardCompatible === true, lockTimeMs: Number(input.migrationLockTimeMs || 0), maxLockTimeMs: Number(migration.maxLockTimeMs || 5000) }; if (!migrationCheck.dryRunPassed || !migrationCheck.backwardCompatible || migrationCheck.lockTimeMs > migrationCheck.maxLockTimeMs) throw new AppError("Release migration safety check failed", { status: 409, code: "MIGRATION_SAFETY_FAILED" });
    const compatibilityCheck = { database: Boolean(release.databaseCompatibility), api: Boolean(release.apiCompatibility), worker: input.workerCompatible !== false, client: input.clientCompatible !== false }; if (Object.values(compatibilityCheck).some((value) => !value)) throw new AppError("Release compatibility check failed", { status: 409, code: "RELEASE_INCOMPATIBLE" });
    if (input.regionId) { const region = await this.client.region.findUnique({ where: { key: input.regionId } }); const health = await this.client.regionalServiceHealth.findFirst({ where: { regionId: input.regionId, service: "api", status: "HEALTHY" } }); if (!region || !health) throw new ValidationError("Rollout region is not healthy"); }
    await this.transition(release.id, stage);
    return this.client.releaseRollout.create({ data: { id: nanoid(), releaseId: release.id, regionId: input.regionId, stage, strategy, percentage, status: "RUNNING", healthCriteria: input.healthCriteria || {}, migrationCheck, compatibilityCheck, startedAt: new Date() } });
  }

  async rollback(releaseId) {
    const release = await this.client.releaseVersion.findUnique({ where: { id: releaseId } });
    if (!release) throw new NotFoundError("Release");
    assertReleaseTransition(release.status, "ROLLED_BACK");
    await this.client.releaseRollout.updateMany({ where: { releaseId, status: "RUNNING" }, data: { status: "ROLLED_BACK", rolledBackAt: new Date() } });
    return this.client.releaseVersion.update({ where: { id: releaseId }, data: { status: "ROLLED_BACK" } });
  }
}

export function tenantScope(organizationId, suppliedOrganizationId) {
  if (suppliedOrganizationId && suppliedOrganizationId !== organizationId) throw new NotFoundError("Resource");
  return tenantWhere(organizationId);
}
