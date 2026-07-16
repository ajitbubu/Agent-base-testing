import { executeTest } from "./executor.js";
import { verifyExecutionEnvelope } from "../../api/src/execution-providers.js";
import { destroyResolvedSecrets, redactResolvedSecrets, resolveRuntimeSecrets } from "./secret-runtime.js";

async function stdin() { const chunks = []; for await (const chunk of process.stdin) chunks.push(chunk); return Buffer.concat(chunks).toString("utf8"); }
if (process.argv[2] !== "execute-envelope") throw new Error("Unsupported worker command");
const envelope = process.env.AQP_EXECUTION_ENVELOPE || await stdin(); const payload = verifyExecutionEnvelope(envelope, process.env.EXECUTION_ENVELOPE_SECRET);
const remaining = Math.max(1, new Date(payload.deadline).getTime() - Date.now()); const resolvedSecrets = [];
try { const testDefinition = resolveRuntimeSecrets(payload.test, { resolved: resolvedSecrets }); const variables = resolveRuntimeSecrets(payload.variables || {}, { resolved: resolvedSecrets }); const result = redactResolvedSecrets(await executeTest(testDefinition, variables, { signal: AbortSignal.timeout(remaining) }), resolvedSecrets); process.stdout.write(`${JSON.stringify(result)}\n`); }
finally { destroyResolvedSecrets(resolvedSecrets); }
