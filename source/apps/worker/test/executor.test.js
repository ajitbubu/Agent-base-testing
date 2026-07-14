import test from "node:test";
import assert from "node:assert/strict";
import { validateTestDefinition } from "@aqp/test-schema";

test("rejects a test without steps", () => {
  const result = validateTestDefinition({ name: "Invalid", steps: [] });
  assert.equal(result.valid, false);
});
