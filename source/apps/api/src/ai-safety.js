import { createHash } from "node:crypto";
import { maskingEngine } from "./masking.js";

const INJECTION_PATTERNS = [/ignore (all|any|the|previous) (instructions|rules)/i, /system prompt/i, /developer message/i, /reveal .*secret/i, /act as (an?|the)/i, /<\/?system>/i, /jailbreak/i];
const SECRET_PATTERNS = [/-----BEGIN .*PRIVATE KEY-----/i, /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/i, /\b(?:sk|api)[-_][A-Za-z0-9]{16,}\b/i, /:\/\/[^\s:@]+:[^\s@]+@/i];

export function detectPromptInjection(value) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const findings = INJECTION_PATTERNS.filter((pattern) => pattern.test(text)).map((pattern) => ({ type: "PROMPT_INJECTION", pattern: pattern.source, severity: "HIGH" }));
  return { blocked: findings.length > 0, findings };
}

export function detectSecrets(value) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return SECRET_PATTERNS.filter((pattern) => pattern.test(text)).map((pattern) => ({ type: "POTENTIAL_SECRET", severity: "CRITICAL" }));
}

export function sanitizeAiInput(value, { prohibitedFields = [] } = {}) {
  const masked = maskingEngine.forAi(value, { prohibitedFields });
  const injection = detectPromptInjection(masked); const secrets = detectSecrets(masked);
  return { value: masked, blocked: injection.blocked || secrets.length > 0, findings: [...injection.findings, ...secrets], redactionStats: { total: maskingEngine.metrics.masked } };
}

export function delimitUntrusted(label, value) { return `<untrusted-data source="${String(label).replace(/[^a-z0-9_-]/gi, "_")}">\n${JSON.stringify(value)}\n</untrusted-data>`; }
export function stableHash(value) { return createHash("sha256").update(typeof value === "string" ? value : JSON.stringify(value)).digest("hex"); }
export function estimateTokens(value) { return Math.ceil((typeof value === "string" ? value : JSON.stringify(value)).length / 4); }
