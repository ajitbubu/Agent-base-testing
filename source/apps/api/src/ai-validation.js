import { validateTestDefinition } from "@aqp/test-schema";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"]);
const BLOCKED_HOSTS = [/localhost/i, /^https?:\/\/(?:127\.|0\.0\.0\.0|169\.254\.|\[?::1)/i];

export function validateGeneratedTest(definition, { operation, allowDestructive = false } = {}) {
  const result = validateTestDefinition(definition); const errors = [...result.errors]; const riskIndicators = [];
  if (definition?.environment?.baseUrl && !/^\{\{[a-zA-Z0-9_.-]+\}\}$|^https?:\/\//.test(String(definition.environment.baseUrl))) errors.push("environment.baseUrl must be an HTTPS/HTTP URL or a variable reference");
  const inspect = (value, path = "test") => { if (!value || typeof value !== "object") return; if (!Array.isArray(value) && value.secretRef !== undefined && !/^secret:\/\/organization\/[^/]+(?:\/project\/[^/]+)?\/[a-zA-Z0-9_.-]+$/.test(String(value.secretRef))) errors.push(`${path}.secretRef is not a scoped secret reference`); for (const [key, child] of Object.entries(value)) inspect(child, `${path}.${key}`); };
  inspect(definition);
  for (const [index, step] of (definition?.steps || []).entries()) {
    const method = String(step.request?.method || "").toUpperCase(); const url = String(step.request?.url || "");
    if (!SAFE_METHODS.has(method)) errors.push(`steps[${index}] uses an unsupported HTTP method`);
    if (operation?.method && method !== String(operation.method).toUpperCase()) errors.push(`steps[${index}] does not match the requested operation method`);
    if (operation?.path && !url.includes(String(operation.path))) errors.push(`steps[${index}] does not target the requested operation path`);
    if (BLOCKED_HOSTS.some((pattern) => pattern.test(url))) errors.push(`steps[${index}] targets a prohibited host`);
    if (!/^\{\{[a-zA-Z0-9_.-]+\}\}/.test(url) && !/^https?:\/\//.test(url)) errors.push(`steps[${index}] URL must use an environment variable or HTTP(S)`);
    if (typeof step.request?.headers?.Authorization === "string" && !/^\{\{[a-zA-Z0-9_.-]+\}\}$/.test(step.request.headers.Authorization)) errors.push(`steps[${index}] embeds authentication data instead of a variable or secret reference`);
    if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) { riskIndicators.push("MUTATING_REQUEST"); if (!allowDestructive && method === "DELETE") errors.push(`steps[${index}] requires explicit destructive-operation approval`); }
    if (JSON.stringify(step).includes("[REDACTED]")) riskIndicators.push("REDACTED_INPUT_DEPENDENCY");
  }
  const confidence = Math.max(0, Math.min(1, 0.96 - errors.length * 0.25 - riskIndicators.length * 0.08));
  return { valid: errors.length === 0, errors, riskIndicators: [...new Set(riskIndicators)], riskLevel: errors.length ? "BLOCKED" : riskIndicators.length ? "HIGH" : "LOW", confidence };
}

export const TEST_GENERATION_OUTPUT_SCHEMA = { type: "object", additionalProperties: false, required: ["tests", "rationale", "confidence"], properties: { tests: { type: "array", minItems: 1, maxItems: 25, items: { type: "object" } }, rationale: { type: "string" }, confidence: { type: "number", minimum: 0, maximum: 1 } } };

export function validateAiOutput(useCase, output) {
  const errors = []; if (!output || typeof output !== "object" || Array.isArray(output)) errors.push("AI output must be a structured object");
  if (useCase === "test_generation") { if (!Array.isArray(output?.tests) || !output.tests.length || output.tests.length > 25) errors.push("test_generation requires 1 to 25 tests"); if (typeof output?.rationale !== "string") errors.push("test_generation rationale is required"); if (!Number.isFinite(output?.confidence) || output.confidence < 0 || output.confidence > 1) errors.push("test_generation confidence must be between 0 and 1"); }
  if (useCase === "failure_classification") { if (typeof output?.primaryClassification !== "string") errors.push("primaryClassification is required"); if (!Number.isFinite(output?.confidence)) errors.push("classification confidence is required"); }
  if (useCase === "root_cause_analysis" && !Array.isArray(output?.hypotheses)) errors.push("root_cause_analysis hypotheses are required");
  return { valid: errors.length === 0, errors };
}
