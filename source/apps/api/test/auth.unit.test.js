import test from "node:test";
import assert from "node:assert/strict";
import { DevelopmentIdentityProvider, createIdentityProvider, hashServiceToken, signDevelopmentToken } from "../src/auth.js";
import { Permissions, effectivePermissions } from "../src/authorization.js";

const secret = "a-development-secret-with-at-least-32-characters";

test("signed development tokens verify and carry trusted tenant identity", async () => {
  const token = signDevelopmentToken({ subject: "dev-owner", organizationId: "org-a", secret });
  const claims = await new DevelopmentIdentityProvider({ secret }).verify(token);
  assert.equal(claims.sub, "dev-owner");
  assert.equal(claims.org_id, "org-a");
});

test("expired development tokens are rejected", async () => {
  const token = signDevelopmentToken({ subject: "dev-owner", organizationId: "org-a", expiresIn: -1, secret });
  await assert.rejects(() => new DevelopmentIdentityProvider({ secret }).verify(token), /expired or invalid/);
});

test("token hashes are deterministic and do not contain the credential", () => {
  const token = "aqp_sa_secret-value";
  assert.equal(hashServiceToken(token), hashServiceToken(token));
  assert.equal(hashServiceToken(token).includes(token), false);
});

test("least-privilege roles expose only their documented permissions", () => {
  const viewer = effectivePermissions({ organizationRole: null, projectRoles: [{ projectId: "p", role: "VIEWER" }] }, "p");
  assert.equal(viewer.has(Permissions.TEST_READ), true);
  assert.equal(viewer.has(Permissions.TEST_WRITE), false);
  assert.equal(viewer.has(Permissions.RUN_EXECUTE), false);
});

test("production startup rejects development authentication", () => {
  assert.throws(() => createIdentityProvider({ AUTH_MODE: "development", NODE_ENV: "production", DEV_AUTH_SECRET: secret }), /cannot be enabled in production/);
});

test("CI service accounts cannot administer runners or execution pools", () => { const permissions = effectivePermissions({ kind: "service", organizationRole: null, projectRoles: [] }, "project-a"); assert.equal(permissions.has(Permissions.RUNNER_MANAGE), false); assert.equal(permissions.has(Permissions.POOL_MANAGE), false); });
