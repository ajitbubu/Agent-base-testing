import test from "node:test";
import assert from "node:assert/strict";
import { ExecutionController } from "../../api/src/execution.js";
import { InMemoryExecutionQueue } from "../../api/src/queue.js";

test("controller reports no work for an empty durable queue", async () => {
  const controller = new ExecutionController({ client: {}, queue: new InMemoryExecutionQueue() });
  assert.equal(await controller.tick(), false);
});
