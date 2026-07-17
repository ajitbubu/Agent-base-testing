import test from "node:test";
import assert from "node:assert/strict";
import { evaluatePlannerSelection, gatePlannerSelection } from "../src/agent-planner-eval.js";
import { createPlanHandler } from "../src/agent-handlers.js";

// Fixture: an API with four tests; two are the labeled must-test set. The eval scores a
// planner's picks against that set and the gate requires full must-test coverage.
const AVAILABLE = ["auth-login", "auth-logout", "profile-get", "profile-update"];
const MUST_TEST = ["auth-login", "profile-update"]; // the ones a reviewer says MUST run

test("full-coverage selection: perfect recall passes the gate", () => {
  const result = evaluatePlannerSelection({ selected: AVAILABLE, expected: MUST_TEST });
  assert.equal(result.recall, 1); // covers every must-test
  assert.equal(result.precision, 0.5); // ran 4, only 2 were required — wasteful, not unsafe
  assert.equal(gatePlannerSelection(result).passed, true);
});

test("a planner that skips a must-test FAILS the gate and names what it missed", () => {
  const result = evaluatePlannerSelection({ selected: ["auth-login"], expected: MUST_TEST });
  assert.equal(result.recall, 0.5);
  assert.deepEqual(result.missed, ["profile-update"]);
  const gate = gatePlannerSelection(result);
  assert.equal(gate.passed, false);
  assert.match(gate.reasons[0], /profile-update/);
});

test("a planner that tests only irrelevant things scores zero recall", () => {
  const result = evaluatePlannerSelection({ selected: ["auth-logout", "profile-get"], expected: MUST_TEST });
  assert.equal(result.recall, 0);
  assert.equal(gatePlannerSelection(result).passed, false);
});

test("precision floor can flag a wasteful planner when configured", () => {
  const result = evaluatePlannerSelection({ selected: AVAILABLE, expected: MUST_TEST });
  assert.equal(gatePlannerSelection(result, { minPrecision: 0.75 }).passed, false); // 0.5 < 0.75
  assert.equal(gatePlannerSelection(result, { minRecall: 1 }).passed, true); // recall-only gate still passes
});

test("no expectations → vacuously complete (recall 1)", () => {
  const result = evaluatePlannerSelection({ selected: ["x"], expected: [] });
  assert.equal(result.recall, 1);
  assert.equal(gatePlannerSelection(result).passed, true);
});

test("the real deterministic-suite planner passes the exit gate (it runs everything)", async () => {
  // Run the ACTUAL planner against a fake project whose versioned tests are AVAILABLE, then
  // score its selection. 'select all versioned tests' has recall 1 by construction, so the
  // deterministic planner meets the Phase 1 exit criterion.
  let savedPlan = null;
  const client = {
    testCase: { async findMany() { return AVAILABLE.map((id) => ({ id })); } },
    agentRun: { async update({ data }) { savedPlan = data.plan; } },
  };
  await createPlanHandler({ client })({ id: "ar1", projectId: "proj", plan: null });
  const result = evaluatePlannerSelection({ selected: savedPlan.testIds, expected: MUST_TEST });
  assert.equal(result.recall, 1);
  assert.equal(gatePlannerSelection(result).passed, true);
});
