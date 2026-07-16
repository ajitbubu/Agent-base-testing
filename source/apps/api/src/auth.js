import { createHash, createHmac, createPublicKey, randomBytes, timingSafeEqual, verify as verifySignature } from "node:crypto";
import { nanoid } from "nanoid";
import { AuthenticationError } from "./errors.js";

const b64url = (value) => Buffer.from(value).toString("base64url");
const jsonPart = (value) => b64url(JSON.stringify(value));
const parsePart = (value) => JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
export const hashServiceToken = (token) => createHash("sha256").update(token).digest("hex");

function assertClaims(payload, { issuer, audience, now = Date.now() }) {
  const seconds = Math.floor(now / 1000);
  if (!payload.sub || !payload.exp || payload.exp <= seconds) throw new AuthenticationError("Token is expired or invalid");
  if (payload.nbf && payload.nbf > seconds) throw new AuthenticationError("Token is not active");
  if (issuer && payload.iss !== issuer) throw new AuthenticationError("Invalid token issuer");
  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (audience && !audiences.includes(audience)) throw new AuthenticationError("Invalid token audience");
}

export function signDevelopmentToken({ subject, organizationId, expiresIn = 3600, secret, issuer = "aqp-development", audience = "aqp-api", now = Date.now() }) {
  if (!secret || secret.length < 32) throw new Error("DEV_AUTH_SECRET must be at least 32 characters");
  const payload = { iss: issuer, aud: audience, sub: subject, org_id: organizationId, iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + expiresIn };
  const encoded = `${jsonPart({ alg: "HS256", typ: "JWT", kid: "development" })}.${jsonPart(payload)}`;
  return `${encoded}.${createHmac("sha256", secret).update(encoded).digest("base64url")}`;
}

export class DevelopmentIdentityProvider {
  constructor({ secret, issuer = "aqp-development", audience = "aqp-api" }) { this.secret = secret; this.issuer = issuer; this.audience = audience; }
  async verify(token) {
    const parts = token.split(".");
    if (parts.length !== 3) throw new AuthenticationError("Invalid bearer token");
    const header = parsePart(parts[0]);
    if (header.alg !== "HS256") throw new AuthenticationError("Invalid token algorithm");
    const expected = createHmac("sha256", this.secret).update(`${parts[0]}.${parts[1]}`).digest();
    const supplied = Buffer.from(parts[2], "base64url");
    if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) throw new AuthenticationError("Invalid bearer token");
    const payload = parsePart(parts[1]);
    assertClaims(payload, this);
    return payload;
  }
}

export class OidcIdentityProvider {
  constructor({ issuer, audience, jwksUri, fetchImpl = fetch, cacheMs = 300000 }) { Object.assign(this, { issuer, audience, jwksUri, fetchImpl, cacheMs }); }
  async keys() {
    if (this.cachedAt && Date.now() - this.cachedAt < this.cacheMs) return this.cachedKeys;
    let uri = this.jwksUri;
    if (!uri) {
      const discovery = await this.fetchImpl(`${this.issuer.replace(/\/$/, "")}/.well-known/openid-configuration`);
      if (!discovery.ok) throw new AuthenticationError("Identity provider unavailable");
      uri = (await discovery.json()).jwks_uri;
      if (!uri) throw new AuthenticationError("Identity provider has no JWKS endpoint");
    }
    const response = await this.fetchImpl(uri);
    if (!response.ok) throw new AuthenticationError("Identity provider unavailable");
    this.cachedKeys = (await response.json()).keys; this.cachedAt = Date.now(); return this.cachedKeys;
  }
  async verify(token) {
    const parts = token.split(".");
    if (parts.length !== 3) throw new AuthenticationError("Invalid bearer token");
    const header = parsePart(parts[0]);
    if (header.alg !== "RS256" || !header.kid) throw new AuthenticationError("Invalid token algorithm");
    const jwk = (await this.keys()).find((key) => key.kid === header.kid && (!key.use || key.use === "sig"));
    if (!jwk || !verifySignature("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(parts[2], "base64url"))) throw new AuthenticationError("Invalid bearer token");
    const payload = parsePart(parts[1]); assertClaims(payload, this); return payload;
  }
}

export function createIdentityProvider(env = process.env, fetchImpl = fetch) {
  const mode = env.AUTH_MODE || "oidc";
  if (mode === "development") {
    if (env.NODE_ENV === "production") throw new Error("Development authentication cannot be enabled in production");
    return new DevelopmentIdentityProvider({ secret: env.DEV_AUTH_SECRET, issuer: env.OIDC_ISSUER || "aqp-development", audience: env.OIDC_AUDIENCE || "aqp-api" });
  }
  if (mode !== "oidc" || !env.OIDC_ISSUER || !env.OIDC_AUDIENCE) throw new Error("OIDC_ISSUER and OIDC_AUDIENCE are required");
  return new OidcIdentityProvider({ issuer: env.OIDC_ISSUER, audience: env.OIDC_AUDIENCE, jwksUri: env.OIDC_JWKS_URI, fetchImpl });
}

async function authenticateServiceToken(client, token) {
  const hash = hashServiceToken(token);
  const record = await client.serviceAccountToken.findUnique({ where: { tokenHash: hash }, include: { serviceAccount: true } });
  if (!record || record.revokedAt || record.expiresAt <= new Date()) throw new AuthenticationError("Service token is revoked, expired, or invalid");
  await client.serviceAccountToken.update({ where: { id: record.id }, data: { lastUsedAt: new Date() } });
  return { kind: "service", subjectId: record.serviceAccount.id, organizationId: record.serviceAccount.organizationId, projectId: record.serviceAccount.projectId, organizationRole: null, projectRoles: [], platformRoles: [] };
}

async function authenticateRunnerToken(client, token) {
  const record = await client.runnerCredential.findUnique({ where: { tokenHash: hashServiceToken(token) }, include: { runner: { include: { capabilities: true, scopes: true } } } });
  if (!record || record.revokedAt || record.expiresAt <= new Date() || record.runner.revokedAt || record.runner.status === "REVOKED") throw new AuthenticationError("Runner credential is revoked, expired, or invalid");
  await client.runnerCredential.update({ where: { id: record.id }, data: { lastUsedAt: new Date() } });
  return { kind: "runner", subjectId: record.runner.id, organizationId: record.runner.organizationId, projectId: record.runner.projectId, poolId: record.runner.poolId, capabilities: record.runner.capabilities.map((item) => item.capability), scopes: record.runner.scopes, organizationRole: null, projectRoles: [], platformRoles: [] };
}

export function authenticationMiddleware({ client, identityProvider }) {
  return async (req, _res, next) => {
    try {
      const match = req.get("authorization")?.match(/^Bearer (\S+)$/i);
      if (!match) throw new AuthenticationError();
      if (match[1].startsWith("aqp_runner_")) req.auth = await authenticateRunnerToken(client, match[1]);
      else if (match[1].startsWith("aqp_sa_")) req.auth = await authenticateServiceToken(client, match[1]);
      else {
        const claims = await identityProvider.verify(match[1]);
        const organizationId = claims.org_id;
        if (!organizationId) throw new AuthenticationError("Token has no tenant claim");
        const user = await client.user.findUnique({ where: { issuer_subject: { issuer: claims.iss, subject: claims.sub } }, include: { memberships: { where: { organizationId } }, projectRoles: { where: { project: { organizationId } } } } });
        if (!user || user.memberships.length !== 1) throw new AuthenticationError("Identity is not a member of this tenant");
        const platformRoles = client.platformRoleAssignment?.findMany ? await client.platformRoleAssignment.findMany({ where: { userId: user.id } }).catch(() => []) : [];
        req.auth = { kind: "user", subjectId: user.id, organizationId, organizationRole: user.memberships[0].role, projectRoles: user.projectRoles, platformRoles };
      }
      next();
    } catch (error) { next(error); }
  };
}

export async function issueServiceToken(client, { serviceAccountId, expiresAt, actor, ip, userAgent }) {
  const secret = `aqp_sa_${randomBytes(32).toString("base64url")}`;
  const record = await client.serviceAccountToken.create({ data: { id: nanoid(), serviceAccountId, tokenHash: hashServiceToken(secret), tokenPrefix: secret.slice(0, 15), expiresAt, createdByUserId: actor.kind === "user" ? actor.subjectId : null, createdIp: ip, userAgent } });
  return { id: record.id, token: secret, tokenPrefix: record.tokenPrefix, expiresAt: record.expiresAt };
}
