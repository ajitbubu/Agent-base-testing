import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { nanoid } from "nanoid";
import { maskingEngine } from "./masking.js";

export const AUDIT_CATEGORIES = Object.freeze([
  "AUTHENTICATION", "AUTHORIZATION", "ORGANIZATION", "PROJECT", "USER", "ROLE", "SERVICE_ACCOUNT",
  "SECRET_MANAGEMENT", "SECRET_ACCESS", "API_DEFINITION", "TEST_CASE", "TEST_VERSION", "EXECUTION",
  "RUNNER", "EVIDENCE", "RETENTION", "LEGAL_HOLD", "DATA_CLASSIFICATION", "COMPLIANCE", "AI", "AI_POLICY",
  "POLICY_VIOLATION", "AUDIT", "SYSTEM"
]);

export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

export const digest = (value) => createHash("sha256").update(typeof value === "string" ? value : canonicalJson(value)).digest("hex");
const safeBigInts = (value) => JSON.parse(JSON.stringify(value, (_key, item) => typeof item === "bigint" ? item.toString() : item));

function eventHashInput(event) {
  return {
    organizationId: event.organizationId, projectId: event.projectId || null,
    actorUserId: event.actorUserId || null, actorRunnerId: event.actorRunnerId || null,
    actorType: event.actorType, actorRole: event.actorRole || null, category: event.category,
    action: event.action, resourceType: event.resourceType, resourceId: event.resourceId,
    sourceIp: event.sourceIp || null, requestId: event.requestId || null,
    correlationId: event.correlationId || null, result: event.result, reason: event.reason || null,
    policyDecision: event.policyDecision || null, previousValueHash: event.previousValueHash || null,
    newValueHash: event.newValueHash || null, metadata: event.metadata || {},
    precedingEventHash: event.precedingEventHash || null, createdAt: new Date(event.createdAt).toISOString()
  };
}

export async function appendAuditEvent(tx, input) {
  if (tx.$executeRawUnsafe) await tx.$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtext($1))", input.organizationId);
  const previous = await tx.auditEvent.findFirst({ where: { organizationId: input.organizationId }, orderBy: { id: "desc" } });
  const createdAt = input.createdAt || new Date();
  const data = {
    organizationId: input.organizationId, projectId: input.projectId || null,
    actorUserId: input.actorUserId || null, actorRunnerId: input.actorRunnerId || null,
    actorType: input.actorType || "system", actorRole: input.actorRole || null,
    category: input.category || "SYSTEM", action: input.action, resourceType: input.resourceType,
    resourceId: String(input.resourceId), sourceIp: input.sourceIp || null,
    requestId: input.requestId || null, correlationId: input.correlationId || null,
    result: input.result || "SUCCESS", reason: input.reason || null,
    policyDecision: input.policyDecision || null,
    previousValueHash: input.previousValue === undefined ? null : digest(maskingEngine.mask(input.previousValue)),
    newValueHash: input.newValue === undefined ? null : digest(maskingEngine.mask(input.newValue)),
    metadata: maskingEngine.mask(input.metadata || {}), precedingEventHash: previous?.integrityHash || null, createdAt
  };
  data.integrityHash = digest(eventHashInput(data));
  return tx.auditEvent.create({ data });
}

export class AuditService {
  constructor(client, { signingKey = process.env.AUDIT_SIGNING_KEY, signingKeyId = process.env.AUDIT_SIGNING_KEY_ID || "unconfigured" } = {}) {
    this.client = client; this.signingKey = signingKey; this.signingKeyId = signingKeyId;
  }

  async record(input) {
    const write = async (tx) => appendAuditEvent(tx, input);
    return this.client.$transaction ? this.client.$transaction(write) : write(this.client);
  }

  async list(organizationId, { projectId, category, action, from, to, take = 200 } = {}) {
    const rows = await this.client.auditEvent.findMany({ where: { organizationId, ...(projectId ? { projectId } : {}), ...(category ? { category } : {}), ...(action ? { action } : {}), ...(from || to ? { createdAt: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } } : {}) }, orderBy: { id: "desc" }, take: Math.min(Number(take) || 200, 1000) });
    return rows.map(safeBigInts);
  }

  async get(organizationId, id) {
    const row = await this.client.auditEvent.findFirst({ where: { id: BigInt(id), organizationId } });
    return row ? safeBigInts(row) : null;
  }

  async verify(organizationId) {
    const events = await this.client.auditEvent.findMany({ where: { organizationId }, orderBy: { id: "asc" } });
    let preceding = null; let failure = null; let checked = 0;
    for (const event of events) {
      if (!event.integrityHash) { preceding = null; continue; }
      checked += 1;
      const expected = digest(eventHashInput(event));
      if (event.precedingEventHash !== preceding || expected !== event.integrityHash) { failure = event; break; }
      preceding = event.integrityHash;
    }
    const sealed = await this.client.auditBatch.findMany({ where: { organizationId }, orderBy: { sealedAt: "asc" } });
    if (!failure) for (const batch of sealed) {
      const actualCount = events.filter((event) => event.id >= batch.firstEventId && event.id <= batch.lastEventId).length;
      if (actualCount !== batch.eventCount) { failure = { id: batch.firstEventId, reason: "sealed batch has missing events" }; break; }
    }
    const status = failure ? "FAILED" : "VERIFIED";
    const check = await this.client.auditIntegrityCheck.create({ data: { id: nanoid(), organizationId, status, firstEventId: events[0]?.id, lastEventId: events.at(-1)?.id, eventsChecked: checked, failureEventId: failure?.id, details: failure ? { reason: failure.reason || "hash chain mismatch" } : { sealedBatches: sealed.length } } });
    return safeBigInts(check);
  }

  async seal(organizationId) {
    const events = await this.client.auditEvent.findMany({ where: { organizationId, integrityHash: { not: null }, batchId: null }, orderBy: { id: "asc" } });
    if (!events.length) return null;
    const rootHash = digest(events.map((event) => event.integrityHash));
    const signature = this.signingKey ? createHmac("sha256", this.signingKey).update(rootHash).digest("base64url") : null;
    const batch = await this.client.auditBatch.create({ data: { id: nanoid(), organizationId, firstEventId: events[0].id, lastEventId: events.at(-1).id, eventCount: events.length, rootHash, signature, signingKeyId: signature ? this.signingKeyId : null } });
    await this.client.auditEvent.updateMany({ where: { organizationId, id: { gte: events[0].id, lte: events.at(-1).id }, batchId: null }, data: { batchId: batch.id } });
    return safeBigInts(batch);
  }

  async export(organizationId, filter = {}) {
    const events = await this.list(organizationId, { ...filter, take: 1000 });
    const manifest = { format: "aqp-audit-export/v1", organizationId, generatedAt: new Date().toISOString(), eventCount: events.length, eventsDigest: digest(events) };
    return { manifest, events, signature: this.signingKey ? createHmac("sha256", this.signingKey).update(digest(manifest)).digest("base64url") : null, signingKeyId: this.signingKey ? this.signingKeyId : null };
  }
}

export function verifySignature(payloadDigest, signature, key) {
  if (!signature || !key) return false;
  const actual = Buffer.from(signature, "base64url"); const expected = createHmac("sha256", key).update(payloadDigest).digest();
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
