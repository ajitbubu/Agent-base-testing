// Backward-compatible privacy helper. Provider invocation lives exclusively in AiGateway.
export function prepareAiContext(input, { maskingEngine, policy = {} } = {}) {
  if (policy.externalAiEnabled === false) return { allowed: false, reason: "EXTERNAL_AI_DISABLED", metadata: { policyDecision: "DENY" } };
  const safe = maskingEngine.forAi(input, { prohibitedFields: policy.prohibitedFields || [] });
  return { allowed: true, context: safe, metadata: { policyDecision: "ALLOW", modelRoute: policy.privateModelRoute || "mock-local", region: policy.region || "local", promptVersion: policy.promptVersion || "v1" } };
}
