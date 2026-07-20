import test from "node:test";
import assert from "node:assert/strict";
import { validateTestDefinition, stepTypes, assertionTypes, browserStepTypes } from "@aqp/test-schema";

// Browser step types + assertions (BROWSER_ENGINE_PHASE_A, T5).

test("browser step + assertion types are registered", () => {
  for (const t of ["navigate", "click", "type", "waitForVisible"]) assert.ok(stepTypes.includes(t), `${t} step`);
  for (const a of ["element_visible", "text", "url"]) assert.ok(assertionTypes.includes(a), `${a} assertion`);
  assert.deepEqual([...browserStepTypes], ["navigate", "click", "type", "waitForVisible"]);
});

test("a valid browser test passes validation", () => {
  const { valid, errors } = validateTestDefinition({
    name: "Browser flow",
    steps: [
      { id: "nav", type: "navigate", url: "https://example.com", assertions: [{ type: "element_visible", selector: "h1", expected: true }, { type: "url", operator: "contains", expected: "example.com" }] },
      { id: "typ", type: "type", selector: "#q", text: "hello" },
      { id: "clk", type: "click", selector: "#go" },
      { id: "wait", type: "waitForVisible", selector: "#results" }
    ]
  });
  assert.equal(valid, true, JSON.stringify(errors));
});

test("browser steps require their fields", () => {
  const r = validateTestDefinition({ name: "bad", steps: [
    { id: "a", type: "navigate" },
    { id: "b", type: "click" },
    { id: "c", type: "type", selector: "#x" }
  ] });
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => /steps\[0\].url is required/.test(e)));
  assert.ok(r.errors.some((e) => /steps\[1\].selector is required/.test(e)));
  assert.ok(r.errors.some((e) => /type requires selector and text/.test(e)));
});

test("a test cannot mix browser and HTTP steps (scoping)", () => {
  const r = validateTestDefinition({ name: "mixed", steps: [
    { id: "nav", type: "navigate", url: "https://example.com" },
    { id: "api", type: "http", request: { method: "GET", url: "https://example.com/api" } }
  ] });
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => /cannot mix browser steps with HTTP/.test(e)));
});
