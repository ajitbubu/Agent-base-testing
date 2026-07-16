export const assertionTypes = [
  "status",
  "json_path",
  "header",
  "response_time"
];

export const TEST_DEFINITION_VERSION = "aqp-test/v2";
export const SUPPORTED_TEST_DEFINITION_VERSIONS = Object.freeze(["aqp-test/v1", TEST_DEFINITION_VERSION]);
export const stepTypes = Object.freeze([
  "http", "graphql", "publish", "consume", "database", "wait", "conditional",
  "loop", "extract", "assert", "cleanup", "plugin"
]);

export function migrateTestDefinition(test) {
  if (!test || typeof test !== "object") return test;
  if (test.schemaVersion === TEST_DEFINITION_VERSION) return structuredClone(test);
  return {
    ...structuredClone(test),
    schemaVersion: TEST_DEFINITION_VERSION,
    steps: (test.steps || []).map((step) => step && typeof step === "object" && !Array.isArray(step) ? ({
      ...step,
      type: step.type || (step.request ? "http" : undefined)
    }) : step)
  };
}

export function validateTestDefinition(test) {
  test = migrateTestDefinition(test);
  const errors = [];
  if (!test || typeof test !== "object") errors.push("Test definition must be an object.");
  if (!test?.name) errors.push("Test name is required.");
  if (!Array.isArray(test?.steps) || test.steps.length === 0) {
    errors.push("At least one test step is required.");
  }

  for (const [index, step] of (test?.steps || []).entries()) {
    if (!step || typeof step !== "object" || Array.isArray(step)) { errors.push(`steps[${index}] must be an object.`); continue; }
    if (!step.id) errors.push(`steps[${index}].id is required.`);
    if (!stepTypes.includes(step.type)) errors.push(`steps[${index}].type is unsupported.`);
    if (step.type === "http") {
      if (!step.request?.method) errors.push(`steps[${index}].request.method is required.`);
      if (!step.request?.url) errors.push(`steps[${index}].request.url is required.`);
    }
    if (step.type === "graphql" && (!step.request?.url || !step.query)) errors.push(`steps[${index}] GraphQL url and query are required.`);
    if (["publish", "consume"].includes(step.type) && (!step.connectionId || !step.destination)) errors.push(`steps[${index}] messaging connectionId and destination are required.`);
    if (step.type === "database" && !step.queryTemplateId) errors.push(`steps[${index}].queryTemplateId is required.`);
    if (step.type === "wait" && (!Number.isFinite(step.durationMs) || step.durationMs < 0 || step.durationMs > 30000)) errors.push(`steps[${index}].durationMs must be between 0 and 30000.`);
    if (step.type === "loop" && (!Number.isInteger(step.maxIterations) || step.maxIterations < 1 || step.maxIterations > 100)) errors.push(`steps[${index}].maxIterations must be between 1 and 100.`);
    for (const assertion of step.assertions || []) {
      if (!assertionTypes.includes(assertion.type)) {
        errors.push(`Unsupported assertion type: ${assertion.type}`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

export class TestEngine {
  constructor(manifest, hooks) {
    this.manifest = Object.freeze({ ...manifest });
    this.hooks = hooks;
  }
  validate(definition, configuration = {}) { return this.hooks.validate(definition, configuration); }
  execute(context) { return this.hooks.execute(context); }
  cancel(executionId, reason) { return this.hooks.cancel?.(executionId, reason); }
  health() { return this.hooks.health?.() || { status: "healthy" }; }
  normalize(result, context) { return normalizeEngineResult(result, { ...context, engine: this.manifest }); }
}

export class TestEngineRegistry {
  #engines = new Map();
  register(engine) {
    if (!(engine instanceof TestEngine)) throw new TypeError("A TestEngine is required");
    const key = `${engine.manifest.id}@${engine.manifest.version}`;
    if (this.#engines.has(key)) throw new Error(`Duplicate engine ${key}`);
    this.#engines.set(key, engine); return engine;
  }
  resolve(id, version) {
    const candidates = [...this.#engines.values()].filter((entry) => entry.manifest.id === id && (!version || entry.manifest.version === version) && !entry.manifest.deprecated);
    const engine = candidates.sort((a, b) => b.manifest.version.localeCompare(a.manifest.version, undefined, { numeric: true }))[0];
    if (!engine) throw new Error(`No compatible engine registered for ${id}${version ? `@${version}` : ""}`);
    return engine;
  }
  list() { return [...this.#engines.values()].map((entry) => entry.manifest); }
}

export function normalizeEngineResult(result = {}, context = {}) {
  const startedAt = result.startedAt || context.startedAt || new Date().toISOString();
  const completedAt = result.completedAt || new Date().toISOString();
  return {
    schemaVersion: "aqp-result/v1",
    engine: { id: context.engine?.id || "unknown", version: context.engine?.version || "unknown" },
    status: String(result.status || "failed").toLowerCase(),
    startedAt,
    completedAt,
    durationMs: result.durationMs ?? Math.max(0, new Date(completedAt) - new Date(startedAt)),
    summary: result.summary || {},
    steps: result.steps || [],
    findings: result.findings || [],
    assertions: result.assertions || [],
    metrics: result.metrics || {},
    artifacts: (result.artifacts || []).map(({ name, type, uri, digest, size, metadata }) => ({ name, type, uri, digest, size, metadata })),
    errors: result.errors || [],
    metadata: { ...(result.metadata || {}), protocol: context.protocol, engineExecutionId: context.executionId }
  };
}

export function validatePluginManifest(manifest, { production = false } = {}) {
  const errors = [];
  if (!manifest?.id || !manifest?.version) errors.push("Plugin id and version are required");
  if (!/^sha256:[a-f0-9]{64}$/i.test(manifest?.imageDigest || "")) errors.push("An immutable sha256 image digest is required");
  if (!manifest?.signature) errors.push("A plugin signature is required");
  if (production && manifest?.vulnerabilityScanStatus !== "PASSED") errors.push("Production plugins require a passed vulnerability scan");
  if (manifest?.permissions?.includes("platform_database")) errors.push("Plugins cannot access the platform database");
  const allowedPermissions = new Set(["network", "secret_reference", "artifact_write"]);
  if ((manifest?.permissions || []).some((permission) => !allowedPermissions.has(permission))) errors.push("Plugin requests an unsupported capability");
  if ((manifest?.capabilities || []).length > 32) errors.push("Plugin requests excessive capabilities");
  if ((manifest?.secretReferences || []).some((reference) => !String(reference).startsWith("secret://"))) errors.push("Plugin secrets must be secret references");
  return { valid: errors.length === 0, errors };
}

export const sampleTest = {
  id: "sample-get-todo",
  name: "Get sample todo",
  version: 1,
  environment: {
    baseUrl: "https://jsonplaceholder.typicode.com"
  },
  steps: [
    {
      id: "get_todo",
      name: "Get todo by ID",
      request: {
        method: "GET",
        url: "{{baseUrl}}/todos/1",
        headers: {
          Accept: "application/json"
        }
      },
      assertions: [
        { type: "status", operator: "equals", expected: 200 },
        { type: "json_path", path: "$.id", operator: "equals", expected: 1 },
        { type: "json_path", path: "$.title", operator: "exists" },
        { type: "response_time", operator: "less_than", expected: 3000 }
      ]
    }
  ]
};
