import test from "node:test";
import assert from "node:assert/strict";
import { assertTransition, retryDelayMs } from "../src/execution-state.js";
import { InMemoryExecutionQueue } from "../src/queue.js";

test("execution state machine accepts documented transitions", () => {
  for (const [from, to] of [["QUEUED", "ASSIGNED"], ["ASSIGNED", "RUNNING"], ["RUNNING", "PASSED"], ["RUNNING", "RETRYING"], ["RETRYING", "DEAD_LETTERED"], ["QUEUED", "CANCELED"]]) assert.doesNotThrow(() => assertTransition(from, to));
});

test("execution state machine rejects invalid and terminal transitions", () => {
  assert.throws(() => assertTransition("QUEUED", "PASSED"), /Invalid execution transition/);
  assert.throws(() => assertTransition("PASSED", "RUNNING"), /Invalid execution transition/);
});

test("retry policy uses bounded exponential backoff", () => {
  assert.equal(retryDelayMs(1, 100), 100); assert.equal(retryDelayMs(4, 100), 800); assert.equal(retryDelayMs(20, 100, 1000), 1000);
});

test("in-memory queue is idempotent and preserves durable job identifiers only", async () => {
  const queue = new InMemoryExecutionQueue(); await queue.enqueue("job-1"); await queue.enqueue("job-1");
  assert.equal(await queue.depth(), 1); assert.equal(await queue.dequeue(), "job-1"); assert.equal(await queue.depth(), 0);
});
