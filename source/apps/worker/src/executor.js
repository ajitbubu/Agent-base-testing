import { JSONPath } from "jsonpath-plus";
import { migrateTestDefinition, validateTestDefinition } from "@aqp/test-schema";

function interpolate(value, context) {
  if (typeof value === "string") {
    return value.replace(/\{\{([^}]+)\}\}/g, (_, key) => {
      const result = key.trim().split(".").reduce((acc, part) => acc?.[part], context);
      return result === undefined || result === null ? `{{${key}}}` : String(result);
    });
  }
  if (Array.isArray(value)) return value.map((item) => interpolate(item, context));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, interpolate(v, context)]));
  }
  return value;
}

function compare(actual, operator, expected) {
  switch (operator) {
    case "equals": return actual === expected;
    case "not_equals": return actual !== expected;
    case "exists": return actual !== undefined && actual !== null;
    case "contains": return String(actual).includes(String(expected));
    case "less_than": return Number(actual) < Number(expected);
    case "greater_than": return Number(actual) > Number(expected);
    default: return false;
  }
}

function evaluateAssertion(assertion, response) {
  let actual;

  if (assertion.type === "status") actual = response.status;
  if (assertion.type === "response_time") actual = response.durationMs;
  if (assertion.type === "header") actual = response.headers[assertion.name?.toLowerCase()];
  if (assertion.type === "json_path") {
    const values = JSONPath({ path: assertion.path, json: response.body, wrap: true });
    actual = values.length === 1 ? values[0] : values;
    if (assertion.operator === "exists") actual = values.length ? values[0] : undefined;
  }

  const passed = compare(actual, assertion.operator, assertion.expected);
  return { ...assertion, actual, passed };
}

export async function executeTest(testDefinition, runtimeVariables = {}, { signal, onProgress = async () => {}, fetchImpl = fetch } = {}) {
  testDefinition = migrateTestDefinition(testDefinition);
  const validation = validateTestDefinition(testDefinition);
  if (!validation.valid) {
    return {
      status: "invalid",
      errors: validation.errors,
      startedAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
      steps: []
    };
  }

  const startedAt = new Date();
  const context = {
    ...(testDefinition.environment || {}),
    ...runtimeVariables,
    steps: {}
  };

  const stepResults = [];

  for (const step of testDefinition.steps) {
    if (signal?.aborted) throw signal.reason || new Error("Execution canceled");
    const request = interpolate(step.request, context);
    const start = performance.now();

    try {
      const response = await fetchImpl(request.url, {
        method: request.method,
        headers: request.headers,
        signal,
        body: ["GET", "HEAD"].includes(request.method.toUpperCase())
          ? undefined
          : JSON.stringify(request.body)
      });

      const durationMs = Math.round(performance.now() - start);
      const contentType = response.headers.get("content-type") || "";
      const body = contentType.includes("application/json")
        ? await response.json()
        : await response.text();

      const normalized = {
        status: response.status,
        durationMs,
        headers: Object.fromEntries([...response.headers.entries()].map(([k, v]) => [k.toLowerCase(), v])),
        body
      };

      const assertions = (step.assertions || []).map((item) =>
        evaluateAssertion(interpolate(item, context), normalized)
      );

      const passed = assertions.every((item) => item.passed);
      const result = {
        id: step.id,
        name: step.name || step.id,
        status: passed ? "passed" : "failed",
        request: { method: request.method, url: request.url },
        response: normalized,
        assertions
      };

      stepResults.push(result);
      await onProgress({ progress: Math.round((stepResults.length / testDefinition.steps.length) * 100), stepId: step.id, status: result.status });
      context.steps[step.id] = { response: normalized };

      if (!passed && testDefinition.stopOnFailure !== false) break;
    } catch (error) {
      stepResults.push({
        id: step.id,
        name: step.name || step.id,
        status: "error",
        request: { method: request.method, url: request.url },
        error: error instanceof Error ? error.message : String(error),
        assertions: []
      });
      await onProgress({ progress: Math.round((stepResults.length / testDefinition.steps.length) * 100), stepId: step.id, status: "error" });
      break;
    }
  }

  const completedAt = new Date();
  const status = stepResults.length === testDefinition.steps.length &&
    stepResults.every((step) => step.status === "passed")
      ? "passed"
      : "failed";

  return {
    testId: testDefinition.id,
    testName: testDefinition.name,
    status,
    startedAt: startedAt.toISOString(),
    completedAt: completedAt.toISOString(),
    durationMs: completedAt.getTime() - startedAt.getTime(),
    steps: stepResults
  };
}
