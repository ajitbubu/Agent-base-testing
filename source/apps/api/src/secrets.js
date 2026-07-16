import { createHash } from "node:crypto";
import { nanoid } from "nanoid";
import { AuthorizationError, NotFoundError, ValidationError } from "./errors.js";

export const SECRET_PROVIDERS = Object.freeze(["vault", "aws", "azure", "gcp", "local"]);
const forbiddenMetadataKeys = /^(?:value|secret|plaintext|password|token|credential|privateKey)$/i;
const cleanMetadata = (metadata = {}) => Object.fromEntries(Object.entries(metadata).filter(([key]) => !forbiddenMetadataKeys.test(key)));

export function parseSecretUri(uri) {
  if (!String(uri).startsWith("secret://")) throw new ValidationError("Secret references must use secret:// URIs");
  const parts = String(uri).slice(9).split("/").filter(Boolean);
  if (parts[0] !== "organization" || !parts[1]) throw new ValidationError("Secret reference must contain an organization scope");
  const projectIndex = parts.indexOf("project");
  return { organizationId: parts[1], projectId: projectIndex >= 0 ? parts[projectIndex + 1] : null, name: parts.at(-1) };
}

export class SecretProvider {
  async validateReference() { throw new Error("Not implemented"); }
  async resolve() { throw new Error("Not implemented"); }
  async rotate() { throw new Error("Provider-native rotation is not configured"); }
  async remove() { return { deleted: false, providerManaged: true }; }
}

export class LocalDevelopmentSecretProvider extends SecretProvider {
  constructor({ values = new Map(), environment = process.env } = {}) { super(); this.values = values; this.environment = environment; }
  key(uri) { return `AQP_LOCAL_SECRET_${createHash("sha256").update(uri).digest("hex").slice(0, 16).toUpperCase()}`; }
  put(uri, value) { if (process.env.NODE_ENV === "production") throw new Error("Local secret provider is forbidden in production"); this.values.set(uri, String(value)); return { version: String(Date.now()) }; }
  async validateReference(uri) { return { valid: this.values.has(uri) || this.environment[this.key(uri)] !== undefined, provider: "local", environmentKey: this.key(uri) }; }
  async resolve(uri) { const value = this.values.get(uri) ?? this.environment[this.key(uri)]; if (value === undefined) throw new Error("Local secret reference was not found"); return { value: String(value), version: "local", requestId: nanoid() }; }
  async rotate(uri, value) { if (value === undefined) throw new ValidationError("Local development rotation requires a provider value"); return this.put(uri, value); }
  async remove(uri) { this.values.delete(uri); return { deleted: true }; }
}

class HttpSecretProvider extends SecretProvider {
  constructor({ fetchImpl = fetch, config = {}, provider }) { super(); this.fetch = fetchImpl; this.config = config; this.provider = provider; }
  async request(url, options = {}) { let response; try { response = await this.fetch(url, options); } catch (cause) { throw new Error(`${this.provider} secret provider unavailable`, { cause }); } if (!response.ok) throw new Error(`${this.provider} secret provider returned ${response.status}`); return response.status === 204 ? {} : response.json(); }
}

export class VaultSecretProvider extends HttpSecretProvider {
  constructor(options = {}) { super({ ...options, provider: "vault" }); }
  path(uri) { return `${this.config.endpoint}/v1/${encodeURIComponent(uri)}`; }
  async validateReference(uri) { await this.request(this.path(uri), { method: "HEAD", headers: this.config.headers }); return { valid: true, provider: "vault" }; }
  async resolve(uri) { const response = await this.request(this.path(uri), { headers: this.config.headers }); return { value: response.data?.data?.value ?? response.data?.value, version: response.data?.metadata?.version, requestId: response.request_id }; }
  async rotate(uri, value) { if (value === undefined) throw new ValidationError("Vault rotation requires a provider value"); const response = await this.request(this.path(uri), { method: "POST", headers: { "Content-Type": "application/json", ...this.config.headers }, body: JSON.stringify({ data: { value } }) }); return { version: String(response.data?.version || Date.now()) }; }
  async remove(uri) { await this.request(this.path(uri), { method: "DELETE", headers: this.config.headers }); return { deleted: true }; }
}

export class AwsSecretsManagerProvider extends HttpSecretProvider {
  constructor(options = {}) { super({ ...options, provider: "aws" }); }
  async validateReference(uri) { await this.request(`${this.config.endpoint}/?Action=DescribeSecret&SecretId=${encodeURIComponent(uri)}`, { headers: this.config.headers }); return { valid: true, provider: "aws" }; }
  async resolve(uri) { const response = await this.request(`${this.config.endpoint}/?Action=GetSecretValue&SecretId=${encodeURIComponent(uri)}`, { headers: this.config.headers }); return { value: response.SecretString, version: response.VersionId, requestId: response.RequestId }; }
  async rotate(uri) { const response = await this.request(`${this.config.endpoint}/?Action=RotateSecret&SecretId=${encodeURIComponent(uri)}`, { method: "POST", headers: this.config.headers }); return { version: response.VersionId || String(Date.now()) }; }
  async remove(uri) { await this.request(`${this.config.endpoint}/?Action=DeleteSecret&SecretId=${encodeURIComponent(uri)}`, { method: "POST", headers: this.config.headers }); return { deleted: true }; }
}
export class AzureKeyVaultProvider extends HttpSecretProvider {
  constructor(options = {}) { super({ ...options, provider: "azure" }); }
  path(uri) { return `${this.config.endpoint}/secrets/${encodeURIComponent(uri)}?api-version=${this.config.apiVersion || "7.4"}`; }
  async validateReference(uri) { await this.request(this.path(uri), { method: "HEAD", headers: this.config.headers }); return { valid: true, provider: "azure" }; }
  async resolve(uri) { const response = await this.request(`${this.config.endpoint}/secrets/${encodeURIComponent(uri)}?api-version=7.4`, { headers: this.config.headers }); return { value: response.value, version: response.id?.split("/").at(-1), requestId: response.requestId }; }
  async rotate(uri, value) { if (value === undefined) throw new ValidationError("Azure Key Vault rotation requires a provider value"); const response = await this.request(this.path(uri), { method: "PUT", headers: { "Content-Type": "application/json", ...this.config.headers }, body: JSON.stringify({ value }) }); return { version: response.id?.split("/").at(-1) || String(Date.now()) }; }
  async remove(uri) { await this.request(this.path(uri), { method: "DELETE", headers: this.config.headers }); return { deleted: true }; }
}
export class GoogleSecretManagerProvider extends HttpSecretProvider {
  constructor(options = {}) { super({ ...options, provider: "gcp" }); }
  path(uri) { return `${this.config.endpoint}/v1/${encodeURIComponent(uri)}`; }
  async validateReference(uri) { await this.request(this.path(uri), { headers: this.config.headers }); return { valid: true, provider: "gcp" }; }
  async resolve(uri) { const response = await this.request(`${this.config.endpoint}/v1/${encodeURIComponent(uri)}:access`, { headers: this.config.headers }); return { value: Buffer.from(response.payload?.data || "", "base64").toString("utf8"), version: response.name?.split("/").at(-1), requestId: response.requestId }; }
  async rotate(uri, value) { if (value === undefined) throw new ValidationError("Google Secret Manager rotation requires a provider value"); const response = await this.request(`${this.path(uri)}:addVersion`, { method: "POST", headers: { "Content-Type": "application/json", ...this.config.headers }, body: JSON.stringify({ payload: { data: Buffer.from(String(value)).toString("base64") } }) }); return { version: response.name?.split("/").at(-1) || String(Date.now()) }; }
  async remove(uri) { await this.request(this.path(uri), { method: "DELETE", headers: this.config.headers }); return { deleted: true }; }
}

export class SecretProviderRegistry {
  constructor({ local = new LocalDevelopmentSecretProvider(), factories = {} } = {}) { this.local = local; this.factories = factories; }
  provider(config = { provider: "local" }) {
    if (config.provider === "local") return this.local;
    const options = { config: { endpoint: config.endpoint, region: config.region, audience: config.metadata?.audience, apiVersion: config.metadata?.apiVersion, pathPrefix: config.metadata?.pathPrefix } };
    const factories = { vault: (o) => new VaultSecretProvider(o), aws: (o) => new AwsSecretsManagerProvider(o), azure: (o) => new AzureKeyVaultProvider(o), gcp: (o) => new GoogleSecretManagerProvider(o), ...this.factories };
    if (!factories[config.provider]) throw new ValidationError("Unsupported secret provider");
    return factories[config.provider](options);
  }
}

export async function resolveSecretReferenceForPurpose(client, registry, { organizationId, referenceUri, actorType = "system", actorId = "execution-controller", purpose }) {
  const secret = await client.secretReference.findFirst({ where: { organizationId, referenceUri, projectId: null, status: "ACTIVE", OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } });
  if (!secret) throw new NotFoundError("Active organization secret reference");
  const providerConfig = secret.providerConfigId ? await client.secretProviderConfig.findFirst({ where: { id: secret.providerConfigId, organizationId, enabled: true } }) : { provider: "local" }; if (!providerConfig) throw new ValidationError("Secret provider is disabled or unavailable");
  try { const result = await registry.provider(providerConfig).resolve(secret.metadata?.providerReference || secret.referenceUri); await client.secretAccessEvent.create({ data: { organizationId, projectId: null, secretReferenceId: secret.id, actorType, actorId, purpose, result: "SUCCESS", providerRequestId: result.requestId } }); return result; }
  catch (error) { await client.secretAccessEvent.create({ data: { organizationId, projectId: null, secretReferenceId: secret.id, actorType, actorId, purpose, result: "FAILED" } }); throw error; }
}

export class SecretService {
  constructor(client, { organizationId, authContext, registry = new SecretProviderRegistry(), audit } = {}) { Object.assign(this, { client, organizationId, authContext, registry, audit }); }
  actorId() { return this.authContext.kind === "service" ? this.authContext.serviceAccountId || this.authContext.subjectId : this.authContext.userId || this.authContext.subjectId; }
  userId() { return this.authContext.kind === "user" ? this.authContext.userId || this.authContext.subjectId : null; }
  async providerFor(secret) { const config = secret.providerConfigId ? await this.client.secretProviderConfig.findFirst({ where: { id: secret.providerConfigId, organizationId: this.organizationId, enabled: true } }) : { provider: "local" }; if (!config) throw new ValidationError("Secret provider is disabled or unavailable"); return this.registry.provider(config); }
  async resolveForAiProvider(referenceUri) { return resolveSecretReferenceForPurpose(this.client, this.registry, { organizationId: this.organizationId, referenceUri, actorType: this.authContext.kind, actorId: this.actorId(), purpose: "ai_provider_authentication" }); }
  providerReference(secret) { return secret.metadata?.providerReference || secret.referenceUri; }
  scopeWhere(id) { return { id, organizationId: this.organizationId }; }
  async list(projectId) { return this.client.secretReference.findMany({ where: { organizationId: this.organizationId, ...(projectId ? { OR: [{ projectId }, { projectId: null }] } : {}) }, orderBy: { createdAt: "desc" } }); }
  async get(id) { return this.client.secretReference.findFirst({ where: this.scopeWhere(id) }); }

  async create(input) {
    if (!input.name || !input.referenceUri) throw new ValidationError("name and referenceUri are required");
    const parsed = parseSecretUri(input.referenceUri);
    if (parsed.organizationId !== this.organizationId || (input.projectId || null) !== parsed.projectId) throw new ValidationError("Secret URI scope must match the trusted tenant and project context");
    if (input.projectId && !await this.client.project.findFirst({ where: { id: input.projectId, organizationId: this.organizationId } })) throw new NotFoundError("Project");
    const providerConfig = input.providerConfigId ? await this.client.secretProviderConfig.findFirst({ where: { id: input.providerConfigId, organizationId: this.organizationId, enabled: true } }) : { provider: "local" };
    if (!providerConfig) throw new NotFoundError("Secret provider configuration");
    const provider = this.registry.provider(providerConfig);
    if (input.providerValue !== undefined) {
      if (!(provider instanceof LocalDevelopmentSecretProvider)) throw new ValidationError("Create secret values through the external provider, then register the reference");
      provider.put(input.providerReference || input.referenceUri, input.providerValue);
    }
    const validation = await provider.validateReference(input.providerReference || input.referenceUri);
    if (!validation.valid) throw new ValidationError("Provider reference could not be validated");
    const secret = await this.client.secretReference.create({ data: { id: nanoid(), organizationId: this.organizationId, projectId: input.projectId || null, providerConfigId: input.providerConfigId || null, name: input.name, referenceUri: input.referenceUri, description: input.description, ownerUserId: input.ownerUserId || this.userId(), expiresAt: input.expiresAt ? new Date(input.expiresAt) : null, rotationDueAt: input.rotationDueAt ? new Date(input.rotationDueAt) : null, allowedServiceAccounts: input.allowedServiceAccounts || [], dependencies: input.dependencies || [], metadata: { ...cleanMetadata(input.metadata), ...(input.providerReference ? { providerReference: input.providerReference } : {}) } } });
    await this.audit?.record({ organizationId: this.organizationId, projectId: secret.projectId, actorUserId: this.userId(), actorType: this.authContext.kind, category: "SECRET_MANAGEMENT", action: "SECRET_REFERENCE_CREATED", resourceType: "secret_reference", resourceId: secret.id, newValue: secret });
    return secret;
  }

  async update(id, input) {
    const secret = await this.get(id); if (!secret) throw new NotFoundError("Secret");
    const data = { ...(input.name !== undefined ? { name: input.name } : {}), ...(input.description !== undefined ? { description: input.description } : {}), ...(input.ownerUserId !== undefined ? { ownerUserId: input.ownerUserId } : {}), ...(input.expiresAt !== undefined ? { expiresAt: input.expiresAt ? new Date(input.expiresAt) : null } : {}), ...(input.rotationDueAt !== undefined ? { rotationDueAt: input.rotationDueAt ? new Date(input.rotationDueAt) : null } : {}), ...(input.allowedServiceAccounts !== undefined ? { allowedServiceAccounts: input.allowedServiceAccounts } : {}), ...(input.dependencies !== undefined ? { dependencies: input.dependencies } : {}), ...(input.metadata !== undefined ? { metadata: cleanMetadata(input.metadata) } : {}) };
    const updated = await this.client.secretReference.update({ where: { id }, data });
    await this.audit?.record({ organizationId: this.organizationId, projectId: secret.projectId, actorUserId: this.userId(), actorType: this.authContext.kind, category: "SECRET_MANAGEMENT", action: "SECRET_REFERENCE_UPDATED", resourceType: "secret_reference", resourceId: id, previousValue: secret, newValue: updated });
    return updated;
  }

  async changeStatus(id, status) { const secret = await this.get(id); if (!secret) throw new NotFoundError("Secret"); const now = new Date(); const updated = await this.client.secretReference.update({ where: { id }, data: { status, ...(status === "DISABLED" ? { disabledAt: now } : {}), ...(status === "REVOKED" ? { revokedAt: now } : {}) } }); await this.audit?.record({ organizationId: this.organizationId, projectId: secret.projectId, actorUserId: this.userId(), actorType: this.authContext.kind, category: "SECRET_MANAGEMENT", action: `SECRET_${status}`, resourceType: "secret_reference", resourceId: id, previousValue: secret, newValue: updated }); return updated; }

  async rotate(id, providerValue) { const secret = await this.get(id); if (!secret) throw new NotFoundError("Secret"); if (secret.status === "REVOKED") throw new ValidationError("Revoked secrets cannot be rotated"); const job = await this.client.secretRotationJob.create({ data: { id: nanoid(), organizationId: this.organizationId, secretReferenceId: id, requestedBy: this.actorId() } }); try { const result = await (await this.providerFor(secret)).rotate(this.providerReference(secret), providerValue); await this.client.secretRotationJob.update({ where: { id: job.id }, data: { status: "COMPLETE", providerVersion: result.version, completedAt: new Date() } }); const updated = await this.client.secretReference.update({ where: { id }, data: { lastRotatedAt: new Date(), status: "ACTIVE" } }); await this.audit?.record({ organizationId: this.organizationId, projectId: secret.projectId, actorUserId: this.userId(), actorType: this.authContext.kind, category: "SECRET_MANAGEMENT", action: "SECRET_ROTATED", resourceType: "secret_reference", resourceId: id, metadata: { providerVersion: result.version } }); return updated; } catch (error) { await this.client.secretRotationJob.update({ where: { id: job.id }, data: { status: "FAILED", error: "Provider rotation failed", completedAt: new Date() } }); throw error; } }

  async remove(id, { force = false } = {}) { const secret = await this.get(id); if (!secret) throw new NotFoundError("Secret"); if (Array.isArray(secret.dependencies) && secret.dependencies.length && !force) throw new ValidationError("Secret has active dependencies; authorized force deletion is required"); await (await this.providerFor(secret)).remove(this.providerReference(secret)); await this.client.secretReference.delete({ where: { id } }); await this.audit?.record({ organizationId: this.organizationId, projectId: secret.projectId, actorUserId: this.userId(), actorType: this.authContext.kind, category: "SECRET_MANAGEMENT", action: "SECRET_REFERENCE_DELETED", resourceType: "secret_reference", resourceId: id, previousValue: secret, metadata: { forced: force } }); }

  async accessHistory(id) { if (!await this.get(id)) throw new NotFoundError("Secret"); return this.client.secretAccessEvent.findMany({ where: { organizationId: this.organizationId, secretReferenceId: id }, orderBy: { createdAt: "desc" }, take: 500 }); }

  async resolveForExecution(id, { runId, projectId, purpose = "test_execution" } = {}) {
    const secret = await this.client.secretReference.findFirst({ where: { id, organizationId: this.organizationId, OR: [{ projectId }, { projectId: null }] } });
    if (!secret) throw new NotFoundError("Secret");
    if (secret.status !== "ACTIVE" || (secret.expiresAt && secret.expiresAt <= new Date())) { await this.logAccess(secret, runId, purpose, "DENIED"); throw new AuthorizationError("Secret is unavailable"); }
    if (this.authContext.kind === "service" && !secret.allowedServiceAccounts.includes(this.authContext.serviceAccountId || this.authContext.subjectId)) { await this.logAccess(secret, runId, purpose, "DENIED"); throw new AuthorizationError("Service account is not assigned to this secret"); }
    const run = await this.client.testRun.findFirst({ where: { id: runId, organizationId: this.organizationId, projectId } });
    if (!run) throw new NotFoundError("Test run");
    try { const resolved = await (await this.providerFor(secret)).resolve(this.providerReference(secret)); await this.logAccess(secret, runId, purpose, "SUCCESS", resolved.requestId); return resolved.value; }
    catch (error) { await this.logAccess(secret, runId, purpose, "FAILED"); throw error; }
  }

  async logAccess(secret, runId, purpose, result, providerRequestId) { return this.client.secretAccessEvent.create({ data: { organizationId: this.organizationId, projectId: secret.projectId, secretReferenceId: secret.id, runId, actorType: this.authContext.kind, actorId: this.actorId(), purpose, result, providerRequestId } }); }
}
