import { createHash } from "node:crypto";

export const secretEnvironmentKey = (reference) => `AQP_RESOLVED_SECRET_${createHash("sha256").update(reference).digest("hex").slice(0, 16).toUpperCase()}`;

export function resolveRuntimeSecrets(value, { environment = process.env, resolved = [] } = {}) {
  if (Array.isArray(value)) return value.map((item) => resolveRuntimeSecrets(item, { environment, resolved }));
  if (value && typeof value === "object") {
    if (typeof value.secretRef === "string") {
      const secret = environment[secretEnvironmentKey(value.secretRef)];
      if (secret === undefined) throw new Error(`Secret reference unavailable: ${value.secretRef}`);
      resolved.push(String(secret)); return String(secret);
    }
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolveRuntimeSecrets(item, { environment, resolved })]));
  }
  return value;
}

export function redactResolvedSecrets(value, secrets) {
  let serialized = JSON.stringify(value);
  for (const secret of secrets) if (secret) serialized = serialized.split(secret).join("[REDACTED]");
  return JSON.parse(serialized);
}

export function destroyResolvedSecrets(secrets) { secrets.fill(""); }
