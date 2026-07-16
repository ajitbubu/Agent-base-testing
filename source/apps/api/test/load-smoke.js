import assert from "node:assert/strict";

const base = process.env.LOAD_BASE_URL || "http://127.0.0.1:4400";
const token = process.env.LOAD_AUTH_TOKEN;
const requests = Math.min(Math.max(Number(process.env.LOAD_REQUESTS || 100), 1), 5000);
const concurrency = Math.min(Math.max(Number(process.env.LOAD_CONCURRENCY || 10), 1), 100);
if (!token) throw new Error("LOAD_AUTH_TOKEN is required and must not be logged");

const durations = []; let failures = 0; let cursor = 0;
async function worker() {
  while (cursor < requests) {
    cursor += 1; const started = performance.now();
    const response = await fetch(`${base}/api/regions`, { headers: { authorization: `Bearer ${token}` } }).catch(() => null);
    durations.push(performance.now() - started); if (!response?.ok) failures += 1;
  }
}
await Promise.all(Array.from({ length: concurrency }, worker));
durations.sort((a, b) => a - b); const p95 = durations[Math.max(0, Math.ceil(durations.length * 0.95) - 1)];
assert.equal(failures, 0); assert.ok(p95 < Number(process.env.LOAD_P95_LIMIT_MS || 500));
process.stdout.write(`${JSON.stringify({ requests, concurrency, failures, p95Ms: Math.round(p95 * 100) / 100 })}\n`);
