// Planner SELECTION eval (Phase 1 agentic, D6). Distinct from the existing AI evaluation
// subsystem, which grades whether a GENERATED test is valid. This grades whether the planner
// CHOSE the right tests to run — a different question. Recall (must-test coverage) is the
// load-bearing metric: a planner that skips the tests that matter ships a confident, signed,
// useless report. This is the Phase 1 exit gate.
//
// Pure and dependency-free so it can be run in a unit test or called by the persisted eval
// subsystem later (wiring into AiEvaluationRun is the tracked follow-up).

export function evaluatePlannerSelection({ selected = [], expected = [] }) {
  const sel = new Set(selected);
  const exp = new Set(expected);
  const hits = [...exp].filter((id) => sel.has(id));
  const missed = [...exp].filter((id) => !sel.has(id)); // must-test the planner skipped — the dangerous class
  const extraneous = [...sel].filter((id) => !exp.has(id)); // ran but not required — wasted, not dangerous
  const recall = exp.size ? hits.length / exp.size : 1; // no expectations → vacuously complete
  const precision = sel.size ? hits.length / sel.size : exp.size ? 0 : 1;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  return { precision, recall, f1, hits: hits.length, missed, extraneous, selectedCount: sel.size, expectedCount: exp.size };
}

// The gate. Defaults to minRecall=1 — Phase 1 requires the planner to cover every must-test.
// precision is advisory (running extra tests is wasteful, not unsafe), so its floor defaults
// to 0. Returns a structured verdict, not a throw, so a caller can log/report either way.
export function gatePlannerSelection(result, { minRecall = 1, minPrecision = 0 } = {}) {
  const reasons = [];
  if (result.recall < minRecall) reasons.push(`recall ${result.recall.toFixed(2)} < ${minRecall} — missed must-test: [${result.missed.join(", ")}]`);
  if (result.precision < minPrecision) reasons.push(`precision ${result.precision.toFixed(2)} < ${minPrecision}`);
  return { passed: reasons.length === 0, reasons };
}
