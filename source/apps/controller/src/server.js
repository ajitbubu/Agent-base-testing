import express from "express";
import { PrismaClient } from "@prisma/client";
import { RedisExecutionQueue } from "../../api/src/queue.js";
import { ExecutionController } from "../../api/src/execution.js";
import { KubernetesExecutionProvider, LocalDockerExecutionProvider } from "../../api/src/execution-providers.js";
import { AiGenerationProcessor } from "../../api/src/ai-generation.js";
import { AiGateway } from "../../api/src/ai-gateway.js";
import { AgentRunProcessor } from "../../api/src/agent-run.js";
import { createDispatchHandler, createPlanHandler } from "../../api/src/agent-handlers.js";
import { resolveSecretReferenceForPurpose, SecretProviderRegistry } from "../../api/src/secrets.js";
import os from "node:os";

const prisma = new PrismaClient();
const queue = await new RedisExecutionQueue().connect();
const providers = { KUBERNETES: new KubernetesExecutionProvider(), LOCAL_DOCKER: new LocalDockerExecutionProvider() };
const controller = new ExecutionController({ client: prisma, queue, providerResolver: (type) => providers[type] });
const aiSecretRegistry = new SecretProviderRegistry();
const aiGateway = new AiGateway(prisma, { maxRetries: Number(process.env.AI_GATEWAY_MAX_RETRIES || 2), credentialResolver: (reference, config) => resolveSecretReferenceForPurpose(prisma, aiSecretRegistry, { organizationId: config.organizationId, referenceUri: reference, purpose: "ai_provider_authentication" }) });
const aiProcessor = new AiGenerationProcessor(prisma, { gateway: aiGateway });
// Phase 1 agentic orchestrator. PLANNING selects the suite deterministically (T4), DISPATCHED
// runs those tests via createRun (T3). GENERATING (candidate tests) and LLM-based planning/
// analysis are the tracked follow-ups. controllerId is stable per process for lease attribution.
const agentProcessor = new AgentRunProcessor(prisma, {
  controllerId: `${os.hostname()}-${process.pid}`,
  handlers: {
    PLANNING: createPlanHandler({ client: prisma }),
    DISPATCHED: createDispatchHandler({ client: prisma, queue }),
  },
});
let cleanupFailures = 0;
const app = express(); app.use(express.json({ limit: "256kb" }));
const internalToken = process.env.CONTROLLER_INTERNAL_TOKEN;
if (process.env.NODE_ENV === "production" && (!internalToken || internalToken.length < 32)) throw new Error("CONTROLLER_INTERNAL_TOKEN must be configured in production");
if (process.env.NODE_ENV === "production" && (!process.env.EXECUTION_ENVELOPE_SECRET || process.env.EXECUTION_ENVELOPE_SECRET.length < 32)) throw new Error("EXECUTION_ENVELOPE_SECRET must be configured in production");
const internalAuth = (req, res, next) => !internalToken || req.get("authorization") === `Bearer ${internalToken}` ? next() : res.status(401).json({ error: "Unauthorized" });

app.get("/health/live", (_req, res) => res.json({ status: "live" }));
app.get("/health/ready", async (_req, res) => { try { await prisma.$queryRaw`SELECT 1`; await queue.depth(); if (Date.now() - lastLoopAt > LOOP_STALE_MS) return res.status(503).json({ status: "loop_stalled" }); res.json({ status: "ready" }); } catch { res.status(503).json({ status: "not_ready" }); } });
app.get("/metrics", async (_req, res) => { const since = new Date(Date.now() - 3600000); const [pending, failed, podFailures, runners, queueDepth, attempts, completed, imagePullFailures, policyViolations] = await Promise.all([prisma.executionJob.count({ where: { status: "READY" } }), prisma.testRun.count({ where: { status: { in: ["FAILED", "DEAD_LETTERED", "TIMED_OUT"] }, createdAt: { gte: since } } }), prisma.executionAttempt.count({ where: { provider: "KUBERNETES", outcome: { in: ["FAILED", "TIMED_OUT"] }, createdAt: { gte: since } } }), prisma.runnerInstance.count({ where: { status: "ONLINE" } }), queue.depth(), prisma.executionAttempt.findMany({ where: { startedAt: { not: null }, createdAt: { gte: since } }, include: { run: { select: { createdAt: true } } } }), prisma.testRun.findMany({ where: { completedAt: { not: null }, startedAt: { not: null }, createdAt: { gte: since } }, select: { startedAt: true, completedAt: true } }), prisma.executionAttempt.count({ where: { error: { contains: "ImagePull" }, createdAt: { gte: since } } }), prisma.auditEvent.count({ where: { action: { contains: "policy_violation" }, createdAt: { gte: since } } })]); const average = (items, fn) => items.length ? Math.round(items.reduce((sum, item) => sum + fn(item), 0) / items.length) : 0; const startup = average(attempts, (item) => item.startedAt - item.run.createdAt); const duration = average(completed, (item) => item.completedAt - item.startedAt); res.type("text/plain").send(`# TYPE aqp_pending_jobs gauge\naqp_pending_jobs ${pending}\n# TYPE aqp_queue_depth gauge\naqp_queue_depth ${queueDepth}\n# TYPE aqp_failed_jobs_hour gauge\naqp_failed_jobs_hour ${failed}\n# TYPE aqp_pod_failures_hour gauge\naqp_pod_failures_hour ${podFailures}\n# TYPE aqp_runners_available gauge\naqp_runners_available ${runners}\n# TYPE aqp_job_startup_latency_ms gauge\naqp_job_startup_latency_ms ${startup}\n# TYPE aqp_execution_duration_ms gauge\naqp_execution_duration_ms ${duration}\n# TYPE aqp_image_pull_failures_total counter\naqp_image_pull_failures_total ${imagePullFailures}\n# TYPE aqp_policy_violations_total counter\naqp_policy_violations_total ${policyViolations}\n# TYPE aqp_job_cleanup_failures_total counter\naqp_job_cleanup_failures_total ${cleanupFailures}\n`); });
app.post("/internal/workers/register", internalAuth, async (req, res) => {
  const capabilities = (req.body.capabilities || []).map((value) => String(value).toUpperCase()).filter((value) => ["FUNCTIONAL", "CONTRACT", "SECURITY", "PERFORMANCE", "GRAPHQL", "MESSAGING", "DATABASE", "BROWSER"].includes(value));
  if (!req.body.id || !req.body.endpoint || !capabilities.length) return res.status(400).json({ error: "id, endpoint, and capabilities are required" });
  const worker = await prisma.workerInstance.upsert({ where: { id: req.body.id }, update: { endpoint: req.body.endpoint, runtimeVersion: req.body.runtimeVersion, capabilities, maxConcurrency: req.body.maxConcurrency || 1, status: "ONLINE", lastHeartbeatAt: new Date(), stoppedAt: null }, create: { id: req.body.id, endpoint: req.body.endpoint, runtimeVersion: req.body.runtimeVersion, capabilities, maxConcurrency: req.body.maxConcurrency || 1 } }); res.status(201).json(worker);
});
app.post("/internal/workers/:workerId/heartbeat", internalAuth, async (req, res) => {
  const now = new Date();
  try {
    await prisma.$transaction([prisma.workerInstance.update({ where: { id: req.params.workerId }, data: { lastHeartbeatAt: now, activeJobs: req.body.activeJobs || 0, status: req.body.draining ? "DRAINING" : "ONLINE" } }), prisma.workerHeartbeat.create({ data: { workerId: req.params.workerId, activeJobs: req.body.activeJobs || 0, metadata: req.body.metadata || {} } })]);
    res.status(204).end();
  } catch (error) {
    // An unknown worker (e.g. one that never completed registration) must never crash the control plane.
    if (error.code === "P2025" || error.code === "P2003") return res.status(404).json({ error: "Unknown worker; re-register required" });
    throw error;
  }
});
app.post("/internal/workers/:workerId/drain", internalAuth, async (req, res) => { await prisma.workerInstance.updateMany({ where: { id: req.params.workerId }, data: { status: "DRAINING", stoppedAt: new Date() } }); res.status(204).end(); });
app.post("/internal/runs/:runId/progress", internalAuth, async (req, res) => {
  const run = await prisma.testRun.findUnique({ where: { id: req.params.runId } });
  if (!run || run.status !== "RUNNING") return res.status(404).json({ error: "Active run not found" });
  const progress = Math.max(0, Math.min(Number(req.body.progress || 0), 100));
  await prisma.executionEvent.create({ data: { runId: run.id, type: "progress", status: "RUNNING", progress, payload: { stepId: req.body.stepId, status: req.body.status } } }); res.status(202).json({ accepted: true });
});

const port = Number(process.env.CONTROLLER_PORT || 4200); const server = app.listen(port, () => process.stdout.write(`${JSON.stringify({ level: "info", component: "execution-controller", message: "listening", port })}\n`));
let stopping = false; let lastLoopAt = Date.now(); const LOOP_INTERVAL_MS = 1000; const LOOP_STALE_MS = 30000;
const loop = async () => { while (!stopping) { lastLoopAt = Date.now(); try { await controller.reconcile(); while (!stopping && await controller.tick()) {} while (!stopping && await aiProcessor.tick()) {} if (!stopping) { await agentProcessor.reap(); await agentProcessor.sweep(); } } catch (error) { cleanupFailures += /cleanup/i.test(error.message) ? 1 : 0; process.stderr.write(`${JSON.stringify({ level: "error", component: "execution-controller", message: error.message })}\n`); } await new Promise((resolve) => setTimeout(resolve, LOOP_INTERVAL_MS)); } };
const loopPromise = loop();
// Drain the in-flight loop iteration before closing the DB/Redis clients, so the loop
// never uses a client that shutdown() already closed ("The client is closed").
async function shutdown() { stopping = true; server.close(); await loopPromise.catch(() => {}); await queue.close(); await prisma.$disconnect(); }
process.on("SIGINT", shutdown); process.on("SIGTERM", shutdown);
