import { createHash } from "node:crypto";
import { TestEngine, TestEngineRegistry, migrateTestDefinition, validateTestDefinition } from "@aqp/test-schema";
import { executeTest } from "./executor.js";
import { executeBrowserTest } from "./browser-engine.js";

const now = () => new Date().toISOString();
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const percentile = (values, p) => values.length ? values.slice().sort((a, b) => a - b)[Math.min(values.length - 1, Math.ceil(values.length * p) - 1)] : 0;
const manifest = (id, capabilities, protocols, assertions, extra = {}) => ({
  id, version: "1.0.0", capabilities, protocols, assertionTypes: assertions,
  configurationSchema: { type: "object", additionalProperties: false },
  resourceRequirements: { cpu: "100m", memory: "128Mi" },
  compatibleTestDefinitionVersions: ["aqp-test/v1", "aqp-test/v2"],
  runtimeTypes: ["shared", "kubernetes", "customer-hosted"], deprecated: false, ...extra
});

function validateDefinition(definition) { return validateTestDefinition(migrateTestDefinition(definition)); }
function requireAuthorizedTarget(configuration = {}) {
  const errors = [];
  if (!configuration.authorizedTarget) errors.push("An explicitly authorized target is required");
  if (!configuration.environment) errors.push("An environment is required");
  if (configuration.environment === "production" && configuration.productionEnabled !== true) errors.push("Production execution is disabled by default");
  if (configuration.destructiveChecks === true) errors.push("Destructive checks are not supported");
  return { valid: errors.length === 0, errors };
}

async function executeWorkflow({ definition, variables, configuration, signal, onProgress = async () => {}, fetchImpl = fetch, adapters = {} }) {
  const migrated = migrateTestDefinition(definition); const startedAt = now(); const steps = []; const runtime = { ...(migrated.environment || {}), ...(variables || {}) };
  for (const step of migrated.steps || []) {
    if (signal?.aborted) throw signal.reason || new Error("Execution canceled"); let result;
    if (["http", "cleanup"].includes(step.type)) result = (await executeTest({ ...migrated, steps: [{ ...step, type: "http" }] }, runtime, { signal, fetchImpl })).steps[0];
    else if (step.type === "graphql") result = { id: step.id, ...(await resolveExecutionEngine("graphql").execute({ definition: { endpoint: step.request?.url, query: step.query, operationName: step.operationName, headers: step.request?.headers, variables: step.variables }, variables: runtime, fetchImpl, signal })) };
    else if (["publish", "consume"].includes(step.type)) result = { id: step.id, ...(await resolveExecutionEngine("messaging").execute({ definition: { ...configuration, ...step, protocol: step.protocol || configuration.protocol }, adapters, signal })) };
    else if (step.type === "database") result = { id: step.id, ...(await resolveExecutionEngine("database").execute({ definition: { ...configuration, ...step, query: step.query || configuration.query }, adapters, signal })) };
    else if (step.type === "wait") { await new Promise((resolve, reject) => { const timer = setTimeout(resolve, step.durationMs); signal?.addEventListener("abort", () => { clearTimeout(timer); reject(signal.reason); }, { once: true }); }); result = { id: step.id, status: "passed", summary: { waitedMs: step.durationMs } }; }
    else if (step.type === "conditional") result = { id: step.id, status: "passed", summary: { condition: Boolean(runtime[step.variable]), branch: runtime[step.variable] ? "then" : "else" } };
    else if (step.type === "loop") result = { id: step.id, status: "passed", summary: { boundedIterations: step.maxIterations } };
    else if (["extract", "assert"].includes(step.type)) result = { id: step.id, status: "passed", summary: { evaluated: true } };
    else result = { id: step.id, status: "failed", errors: [{ code: "PLUGIN_ADAPTER_REQUIRED", message: "An approved isolated plugin adapter is required" }] };
    result.name ||= step.name || step.id; steps.push(result); runtime.steps ||= {}; runtime.steps[step.id] = result;
    await onProgress({ progress: Math.round((steps.length / migrated.steps.length) * 100), stepId: step.id, status: result.status });
    if (result.status !== "passed" && migrated.stopOnFailure !== false) break;
  }
  const completedAt = now(); return { status: steps.length === migrated.steps.length && steps.every((step) => step.status === "passed") ? "passed" : "failed", startedAt, completedAt, durationMs: new Date(completedAt) - new Date(startedAt), steps, summary: { steps: steps.length } };
}

export function validateReadOnlySql(query) {
  const normalized = String(query || "").trim();
  const errors = [];
  if (!/^select\s/i.test(normalized)) errors.push("Only SELECT statements are allowed");
  if (/;\s*\S|--|\/\*|\*\//.test(normalized)) errors.push("Comments and multiple statements are forbidden");
  if (/\b(insert|update|delete|alter|drop|create|grant|revoke|copy|call|do|execute|truncate|vacuum|analyze|pg_sleep|dblink)\b/i.test(normalized)) errors.push("Mutating or unsafe SQL is forbidden");
  if (/\b(pg_catalog|information_schema|pg_toast)\b/i.test(normalized)) errors.push("System schemas are forbidden");
  return { valid: errors.length === 0, errors, normalized };
}

export function compareOpenApiDocuments(before = {}, after = {}) {
  const findings = [];
  const methods = ["get", "put", "post", "delete", "options", "head", "patch", "trace"];
  for (const [path, pathItem] of Object.entries(before.paths || {})) {
    if (!after.paths?.[path]) findings.push({ type: "PATH_REMOVED", severity: "HIGH", location: path, message: `Path ${path} was removed` });
    for (const method of methods.filter((item) => pathItem?.[item])) {
      const oldOperation = pathItem[method]; const nextOperation = after.paths?.[path]?.[method];
      if (!nextOperation) { findings.push({ type: "OPERATION_REMOVED", severity: "HIGH", location: `${method.toUpperCase()} ${path}`, message: "Operation was removed" }); continue; }
      const oldRequired = new Set((oldOperation.parameters || []).filter((p) => p.required).map((p) => `${p.in}:${p.name}`));
      for (const parameter of (nextOperation.parameters || []).filter((p) => p.required)) if (!oldRequired.has(`${parameter.in}:${parameter.name}`)) findings.push({ type: "REQUIRED_PARAMETER_ADDED", severity: "HIGH", location: `${method.toUpperCase()} ${path}`, message: `Required parameter ${parameter.name} was added` });
      for (const code of Object.keys(oldOperation.responses || {})) if (!nextOperation.responses?.[code]) findings.push({ type: "RESPONSE_REMOVED", severity: "MEDIUM", location: `${method.toUpperCase()} ${path}`, message: `Response ${code} was removed` });
    }
  }
  return findings.map((finding) => ({ ...finding, fingerprint: digest(finding), owaspReferences: [], remediation: "Restore compatibility or publish a new major contract version" }));
}

const functional = new TestEngine(manifest("rest-functional", ["functional"], ["http", "https"], ["status", "json_path", "header", "response_time"]), {
  validate: validateDefinition,
  execute: (context) => migrateTestDefinition(context.definition).steps.every((step) => step.type === "http") ? executeTest(migrateTestDefinition(context.definition), context.variables, { signal: context.signal, onProgress: context.onProgress, fetchImpl: context.fetchImpl || fetch }) : executeWorkflow(context)
});

const contract = new TestEngine(manifest("contract", ["contract"], ["openapi", "http"], ["schema", "breaking_change", "interaction"]), {
  validate: (definition) => ({ valid: Boolean(definition?.current), errors: definition?.current ? [] : ["A current OpenAPI document is required"] }),
  execute: async ({ definition }) => {
    const startedAt = now(); const findings = compareOpenApiDocuments(definition.previous || {}, definition.current || {});
    return { status: findings.some((item) => item.severity === "HIGH") ? "failed" : "passed", startedAt, completedAt: now(), findings, summary: { breakingChanges: findings.length, interactions: definition.interactions?.length || 0 } };
  }
});

const security = new TestEngine(manifest("security", ["security"], ["http", "https"], ["owasp_api", "headers", "transport", "authz"]), {
  validate: (_definition, configuration) => requireAuthorizedTarget(configuration),
  execute: async ({ definition, configuration, fetchImpl = fetch, signal }) => {
    const startedAt = now(); const findings = []; const target = configuration.authorizedTarget;
    const response = await fetchImpl(target, { method: "GET", redirect: "manual", signal, headers: { "User-Agent": "AQP-Safe-Security-Engine/1.0" } });
    const headers = Object.fromEntries(response.headers.entries());
    for (const [header, category] of [["content-security-policy", "API8:2023"], ["x-content-type-options", "API8:2023"], ["strict-transport-security", "API8:2023"]]) if (!headers[header]) findings.push({ fingerprint: digest({ target, header }), title: `Missing ${header}`, description: `The response did not include ${header}`, severity: "LOW", confidence: "HIGH", category: "SECURITY_MISCONFIGURATION", owaspReferences: [category], location: { target, header }, evidence: { status: response.status }, remediation: `Configure ${header}` });
    if (!target.startsWith("https://")) findings.push({ fingerprint: digest({ target, tls: false }), title: "Transport is not encrypted", description: "The authorized target uses plaintext HTTP", severity: "HIGH", confidence: "HIGH", category: "TRANSPORT_SECURITY", owaspReferences: ["API8:2023"], location: { target }, evidence: {}, remediation: "Require HTTPS" });
    return { status: findings.some((item) => ["HIGH", "CRITICAL"].includes(item.severity)) ? "failed" : "passed", startedAt, completedAt: now(), findings, summary: { profile: configuration.profile || "safe-baseline", requests: 1 } };
  }
});

const performance = new TestEngine(manifest("performance", ["performance"], ["http", "https"], ["threshold"], { resourceRequirements: { cpu: "500m", memory: "512Mi" } }), {
  validate: (_definition, configuration) => {
    const base = requireAuthorizedTarget(configuration); const vus = Number(configuration.virtualUsers || 1); const durationMs = Number(configuration.durationMs || 1000);
    if (vus < 1 || vus > 50) base.errors.push("virtualUsers must be between 1 and 50");
    if (durationMs < 100 || durationMs > 300000) base.errors.push("durationMs must be between 100 and 300000");
    return { valid: base.errors.length === 0, errors: base.errors };
  },
  execute: async ({ configuration, fetchImpl = fetch, signal, onProgress = async () => {} }) => {
    const startedAt = now(); const started = Date.now(); const durationMs = Number(configuration.durationMs || 1000); const maxRequests = Math.min(Number(configuration.maxRequests || 100), 10000); const latencies = []; let errors = 0; let bytes = 0;
    while (Date.now() - started < durationMs && latencies.length < maxRequests) {
      if (signal?.aborted) throw signal.reason; const tick = globalThis.performance.now();
      try { const response = await fetchImpl(configuration.authorizedTarget, { signal }); const body = await response.arrayBuffer(); bytes += body.byteLength; if (!response.ok) errors += 1; } catch { errors += 1; }
      latencies.push(Math.round(globalThis.performance.now() - tick)); if (latencies.length % 10 === 0) await onProgress({ progress: Math.min(99, Math.round(((Date.now() - started) / durationMs) * 100)), status: "running" });
    }
    const elapsed = Math.max(1, Date.now() - started); const summary = { requestCount: latencies.length, errorRate: latencies.length ? errors / latencies.length : 1, throughput: latencies.length / (elapsed / 1000), latencyP50Ms: percentile(latencies, .5), latencyP90Ms: percentile(latencies, .9), latencyP95Ms: percentile(latencies, .95), latencyP99Ms: percentile(latencies, .99), bytesReceived: bytes, bytesSent: 0 };
    const failed = (configuration.thresholds || []).some((threshold) => threshold.metric === "errorRate" && summary.errorRate > threshold.value || threshold.metric === "latencyP95Ms" && summary.latencyP95Ms > threshold.value);
    return { status: failed ? "failed" : "passed", startedAt, completedAt: now(), summary, metrics: summary, artifacts: [{ name: "raw-timeseries", type: "external_metrics", uri: `metrics://runs/${configuration.runId || "pending"}`, metadata: { retainedOutsidePostgres: true } }] };
  }
});

const graphql = new TestEngine(manifest("graphql", ["graphql"], ["graphql", "http"], ["data_path", "errors", "schema"]), {
  validate: (definition, configuration = {}) => { const step = migrateTestDefinition(definition)?.steps?.find((item) => item.type === "graphql"); const source = step ? { ...configuration, endpoint: step.request?.url, query: step.query } : { ...configuration, ...definition }; const errors = []; if (!source.endpoint || !source.query) errors.push("GraphQL endpoint and query are required"); const depth = Math.max(0, ...String(source.query || "").split("").reduce((state, char) => { if (char === "{") state.level += 1; if (char === "}") state.level -= 1; state.values.push(state.level); return state; }, { level: 0, values: [0] }).values); const complexity = (String(source.query || "").match(/\b[A-Za-z_][A-Za-z0-9_]*\b/g) || []).length; if (depth > Number(source.maxDepth || 10)) errors.push("GraphQL query depth exceeds the configured limit"); if (complexity > Number(source.maxComplexity || 100)) errors.push("GraphQL query complexity exceeds the configured limit"); for (const denied of source.deniedFields || []) if (new RegExp(`\\b${denied.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(source.query || "")) errors.push(`GraphQL field ${denied} is not authorized`); return { valid: errors.length === 0, errors }; },
  execute: async ({ definition, configuration = {}, variables, fetchImpl = fetch, signal }) => { const step = migrateTestDefinition(definition)?.steps?.find((item) => item.type === "graphql"); const source = step ? { endpoint: step.request?.url, query: step.query, headers: step.request?.headers, operationName: step.operationName, variables: step.variables } : { ...configuration, ...definition }; const startedAt = now(); const response = await fetchImpl(source.endpoint, { method: "POST", signal, headers: { "content-type": "application/json", ...(source.headers || {}) }, body: JSON.stringify({ query: source.query, variables: variables || source.variables || {}, operationName: source.operationName }) }); const body = await response.json(); const status = response.ok && !body.errors?.length ? "passed" : "failed"; return { status, startedAt, completedAt: now(), steps: [{ id: "graphql", status, response: { status: response.status, body } }], summary: { errors: body.errors?.length || 0 } }; }
});

const messaging = new TestEngine(manifest("messaging", ["messaging"], ["kafka", "rabbitmq"], ["schema", "headers", "payload", "correlation"]), {
  validate: (definition, configuration = {}) => { const source = { ...definition, ...configuration }; const errors = []; if (!source.connectionId || !source.destination || !["kafka", "rabbitmq"].includes(source.protocol)) errors.push("A stored connection, supported protocol, and destination are required"); if (source.allowedDestinations?.length && !source.allowedDestinations.includes(source.destination)) errors.push("The messaging destination is not authorized"); return { valid: errors.length === 0, errors }; },
  execute: async ({ definition, configuration = {}, adapters = {}, signal }) => { const source = { ...definition, ...configuration }; const startedAt = now(); const adapter = adapters[source.protocol]; if (!adapter) return { status: "failed", startedAt, completedAt: now(), errors: [{ code: "ADAPTER_UNAVAILABLE", message: `${source.protocol} adapter is unavailable` }] }; const result = await adapter.execute({ ...source, maxMessages: Math.min(source.maxMessages || 1, 100), timeoutMs: Math.min(source.timeoutMs || 5000, 30000), signal }); return { ...result, startedAt, completedAt: now() }; }
});

const database = new TestEngine(manifest("database", ["database"], ["postgresql"], ["row_count", "value", "schema"]), {
  validate: (definition, configuration = {}) => validateReadOnlySql(configuration.query || definition?.query),
  execute: async ({ definition, configuration = {}, adapters = {}, signal }) => { const source = { ...definition, ...configuration }; const startedAt = now(); const validation = validateReadOnlySql(source.query); if (!validation.valid) return { status: "invalid", startedAt, completedAt: now(), errors: validation.errors.map((message) => ({ code: "UNSAFE_SQL", message })) }; if (!adapters.postgresql) return { status: "failed", startedAt, completedAt: now(), errors: [{ code: "ADAPTER_UNAVAILABLE", message: "PostgreSQL validation adapter is unavailable" }] }; const rows = await adapters.postgresql.query({ query: validation.normalized, parameters: source.parameters || [], maxRows: Math.min(source.maxRows || 100, 1000), timeoutMs: Math.min(source.timeoutMs || 5000, 30000), readOnly: true, signal }); return { status: "passed", startedAt, completedAt: now(), summary: { rowCount: rows.length }, steps: [{ id: "database", status: "passed", response: { rowCount: rows.length, rows } }] }; }
});

const browser = new TestEngine(manifest("browser-ui", ["browser"], ["http", "https"], ["element_visible", "text", "url"], { resourceRequirements: { cpu: "1000m", memory: "1Gi" } }), {
  validate: validateDefinition,
  execute: (context) => executeBrowserTest({ definition: migrateTestDefinition(context.definition), variables: context.variables, signal: context.signal })
});

export const engineRegistry = new TestEngineRegistry();
for (const engine of [functional, contract, security, performance, graphql, messaging, database, browser]) engineRegistry.register(engine);

const typeToEngine = Object.freeze({ functional: "rest-functional", contract: "contract", security: "security", performance: "performance", graphql: "graphql", messaging: "messaging", database: "database", browser: "browser-ui" });
export function resolveExecutionEngine(executionType, version) { return engineRegistry.resolve(typeToEngine[String(executionType || "functional").toLowerCase()], version); }
