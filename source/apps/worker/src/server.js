import cors from "cors";
import express from "express";
import { engineRegistry, resolveExecutionEngine } from "./engines.js";
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { context, propagation, trace } from "@opentelemetry/api";
import { destroyResolvedSecrets, redactResolvedSecrets, resolveRuntimeSecrets } from "./secret-runtime.js";
import { createProtocolAdapters } from "./protocol-adapters.js";
const tracer = trace.getTracer("aqp-worker");

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

app.get("/health", (_, res) => {
  res.json({ status: "ok", service: "worker", engines: engineRegistry.list().map(({ id, version, capabilities, protocols }) => ({ id, version, capabilities, protocols })) });
});

// Stable identity so a restarting worker re-registers into its existing row instead
// of leaving a new random-UUID ghost each boot. In Kubernetes HOSTNAME is the unique
// pod name; locally os.hostname() is stable across restarts. randomUUID is the last
// resort (keeps behaviour when no stable host identity is available).
const workerId = process.env.WORKER_ID || (process.env.HOSTNAME ? `worker-${process.env.HOSTNAME}` : `worker-${hostname() || randomUUID()}`);
const controllerUrl = process.env.EXECUTION_CONTROLLER_URL || "http://localhost:4200";
const internalToken = process.env.CONTROLLER_INTERNAL_TOKEN;
const endpoint = process.env.WORKER_ADVERTISED_URL || `http://localhost:${process.env.WORKER_PORT || 4100}`;
const capabilities = (process.env.WORKER_CAPABILITIES || "functional,contract,security,performance,graphql,messaging,database,browser").split(",");
const active = new Map(); let draining = false;
app.get("/health/live", (_req, res) => res.json({ status: "live" }));
app.get("/health/ready", (_req, res) => res.status(draining ? 503 : 200).json({ status: draining ? "draining" : "ready", activeJobs: active.size }));
const controllerRequest = (path, body) => fetch(`${controllerUrl}${path}`, { method: "POST", headers: { "Content-Type": "application/json", ...(internalToken ? { Authorization: `Bearer ${internalToken}` } : {}) }, body: JSON.stringify(body) });

app.post("/execute", async (req, res) => {
  if (draining) return res.status(503).json({ error: "Worker draining" });
  const runId = req.body.runId; if (!runId || active.has(runId)) return res.status(active.has(runId) ? 409 : 400).json({ error: "Invalid or duplicate run" });
  const abort = new AbortController(); active.set(runId, abort);
  const resolvedSecrets = [];
  process.stdout.write(`${JSON.stringify({ level: "info", component: "execution-worker", message: "execution started", runId, workerId })}\n`);
  const timeout = setTimeout(() => abort.abort(new DOMException("Execution timed out", "TimeoutError")), Math.max(1, new Date(req.body.deadline).getTime() - Date.now()));
  return tracer.startActiveSpan("worker.execute", { attributes: { "aqp.run.id": runId } }, propagation.extract(context.active(), req.headers), async (span) => { try {
    const testDefinition = resolveRuntimeSecrets(req.body.test, { resolved: resolvedSecrets }); const variables = resolveRuntimeSecrets(req.body.variables || {}, { resolved: resolvedSecrets });
    const configuration = resolveRuntimeSecrets(req.body.configuration || {}, { resolved: resolvedSecrets });
    const engine = resolveExecutionEngine(req.body.executionType, req.body.engineVersion);
    const validation = engine.validate(testDefinition, configuration);
    const rawResult = validation.valid
      ? await engine.execute({ definition: testDefinition, variables, configuration: { ...configuration, runId }, adapters: createProtocolAdapters(configuration), signal: abort.signal, onProgress: (event) => controllerRequest(`/internal/runs/${runId}/progress`, event).catch(() => {}) })
      : { status: "invalid", errors: validation.errors.map((message) => ({ code: "INVALID_CONFIGURATION", message })) };
    const result = redactResolvedSecrets(engine.normalize(rawResult, { executionId: runId, protocol: req.body.protocol }), resolvedSecrets);
    res.status(result.status === "invalid" ? 400 : 200).json(result);
  } catch (error) { res.status(error.name === "TimeoutError" ? 408 : 500).json({ error: error.message }); }
  finally { destroyResolvedSecrets(resolvedSecrets); clearTimeout(timeout); active.delete(runId); span.end(); process.stdout.write(`${JSON.stringify({ level: "info", component: "execution-worker", message: "execution finished", runId, workerId })}\n`); } });
});

const port = Number(process.env.WORKER_PORT || 4100);
const registrationBody = { id: workerId, endpoint, runtimeVersion: process.env.WORKER_RUNTIME_VERSION || "aqp-worker-local", capabilities, maxConcurrency: Number(process.env.WORKER_CONCURRENCY || 1) };
// Register with retry/backoff: a worker that starts before the controller is ready (a common
// `npm run dev` race) — or one the controller has forgotten — must keep trying, otherwise it
// silently never receives work.
async function register() {
  for (let attempt = 0; !draining; attempt++) {
    try {
      const response = await controllerRequest("/internal/workers/register", registrationBody);
      if (response.ok) { process.stdout.write(`${JSON.stringify({ level: "info", component: "execution-worker", message: "registered", workerId })}\n`); return true; }
    } catch { /* controller unreachable; fall through to backoff and retry */ }
    await new Promise((resolve) => setTimeout(resolve, Math.min(10000, 500 * 2 ** attempt)));
  }
  return false;
}
const server = app.listen(port, () => { console.log(`Worker listening on ${port}`); register(); });
const heartbeat = setInterval(async () => {
  try {
    const response = await controllerRequest(`/internal/workers/${workerId}/heartbeat`, { activeJobs: active.size, draining, metadata: { runtime: process.version } });
    if (response.status === 404) await register(); // controller no longer knows this worker; re-register
  } catch { /* transient failure; the next heartbeat retries */ }
}, Number(process.env.WORKER_HEARTBEAT_INTERVAL_MS || 10000)); heartbeat.unref();
async function shutdown() { draining = true; clearInterval(heartbeat); await controllerRequest(`/internal/workers/${workerId}/drain`, {}).catch(() => {}); server.close(); const deadline = Date.now() + Number(process.env.WORKER_SHUTDOWN_GRACE_MS || 30000); while (active.size && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100)); for (const abort of active.values()) abort.abort(new Error("Worker shutting down")); }
process.on("SIGINT", shutdown); process.on("SIGTERM", shutdown);
