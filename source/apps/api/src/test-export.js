// Open-source code export (roadmap E1 / feature-parity #11).
//
// Turns a canonical AQP test definition into runnable open-source code the user
// owns outright — the answer to the competitor's "downloadable, no lock-in" wedge.
// This module is PURE and dependency-free (only `migrateTestDefinition` from the
// shared schema) so it can be unit-tested without a DB, a worker, or a network.
//
// Fidelity contract: the generated assertions mirror the worker executor's
// semantics exactly (apps/worker/src/executor.js `compare`/`evaluateAssertion`),
// including the JSONPath single-vs-array unwrap, so an exported test passes iff
// the platform run passes. When a step type has no faithful mapping yet we emit a
// visible `// [unsupported]` marker rather than silently dropping it — an export
// that quietly omits coverage is worse than one that admits the gap.

import { migrateTestDefinition } from "@aqp/test-schema";

export const EXPORT_FORMATS = Object.freeze(["playwright"]);

// Step types this version can faithfully render. http + graphql both become a
// single HTTP request; everything else is marked unsupported (honest, not silent).
const EXPORTABLE_STEP_TYPES = new Set(["http", "graphql"]);

function toFilename(name, format) {
  const slug = String(name || "test")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "test";
  return format === "playwright" ? `${slug}.spec.js` : `${slug}.txt`;
}

// Render a string that may contain {{VAR}} tokens as a JS template literal,
// substituting each token with `${process.env.VAR ?? ""}`. Runtime variables the
// platform injects (baseUrl, tokens) thus become env vars in the exported code —
// no secret values are ever baked in. Returns a quoted/backticked JS expression.
function jsStringLiteral(value) {
  const str = String(value ?? "");
  if (!/\{\{\s*[\w.-]+\s*\}\}/.test(str)) {
    return JSON.stringify(str);
  }
  const escaped = str
    .replace(/\\/g, "\\\\")
    .replace(/`/g, "\\`")
    .replace(/\$\{/g, "\\${")
    .replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_m, name) => "${process.env." + envKey(name) + ' ?? ""}');
  return "`" + escaped + "`";
}

function envKey(name) {
  return String(name).replace(/[^\w]/g, "_").toUpperCase();
}

// Detect referenced {{VAR}} names across the definition so the header can tell the
// user which env vars to set before running.
function collectVariables(test) {
  const names = new Set();
  const scan = (v) => {
    if (typeof v === "string") {
      for (const m of v.matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)) names.add(envKey(m[1]));
    } else if (Array.isArray(v)) {
      v.forEach(scan);
    } else if (v && typeof v === "object") {
      Object.values(v).forEach(scan);
    }
  };
  scan(test.steps || []);
  return [...names].sort();
}

function httpMethod(step) {
  if (step.type === "graphql") return "POST";
  return String(step.request?.method || "GET").toUpperCase();
}

function requestUrl(step) {
  return step.request?.url || "";
}

// Map one assertion to a Playwright `expect(...)` line, given the JS identifiers
// holding the response, its parsed body, and the elapsed-ms measurement.
function renderAssertion(assertion, refs) {
  const { statusExpr, headerExpr, timeExpr } = refs;
  switch (assertion.type) {
    case "status":
      return operatorExpect(statusExpr, assertion.operator, assertion.expected);
    case "response_time":
      return operatorExpect(timeExpr, assertion.operator, assertion.expected);
    case "header":
      return operatorExpect(`${headerExpr}[${JSON.stringify(String(assertion.name || "").toLowerCase())}]`, assertion.operator, assertion.expected);
    case "json_path":
      return null; // handled specially by the caller (needs a JSONPath eval line)
    default:
      return `    // [unsupported] assertion type ${JSON.stringify(assertion.type)} was skipped`;
  }
}

// Turn (actualExpr, operator, expected) into a Playwright expectation that matches
// the worker's compare() semantics one-for-one.
function operatorExpect(actualExpr, operator, expected) {
  const exp = JSON.stringify(expected);
  switch (operator) {
    case "equals":
      return `    expect(${actualExpr}).toStrictEqual(${exp});`;
    case "not_equals":
      return `    expect(${actualExpr}).not.toStrictEqual(${exp});`;
    case "exists":
      return `    expect(${actualExpr} !== undefined && ${actualExpr} !== null).toBe(true);`;
    case "contains":
      return `    expect(String(${actualExpr})).toContain(String(${exp}));`;
    case "less_than":
      return `    expect(Number(${actualExpr})).toBeLessThan(Number(${exp}));`;
    case "greater_than":
      return `    expect(Number(${actualExpr})).toBeGreaterThan(Number(${exp}));`;
    default:
      return `    // [unsupported] operator ${JSON.stringify(operator)} on ${actualExpr}`;
  }
}

function renderStep(step, index) {
  const lines = [];
  const v = `s${index + 1}`;
  const label = step.name || step.id || `step ${index + 1}`;
  lines.push(`    // Step ${index + 1}: ${label}`);

  if (!EXPORTABLE_STEP_TYPES.has(step.type)) {
    lines.push(`    // [unsupported] step type ${JSON.stringify(step.type)} is not exportable in this version; edit by hand.`);
    return { lines, usesJsonPath: false };
  }

  const method = httpMethod(step);
  const opts = [`method: ${JSON.stringify(method)}`];
  const headers = step.request?.headers;
  if (headers && typeof headers === "object" && Object.keys(headers).length) {
    const entries = Object.entries(headers).map(([k, val]) => `${JSON.stringify(k)}: ${jsStringLiteral(val)}`);
    opts.push(`headers: { ${entries.join(", ")} }`);
  }
  // Body: graphql packs { query, variables }; http passes request.body through.
  const body = step.type === "graphql"
    ? { query: step.query, variables: step.variables || {} }
    : step.request?.body;
  if (body !== undefined && body !== null && !(typeof body === "object" && !Array.isArray(body) && Object.keys(body).length === 0)) {
    opts.push(`data: ${JSON.stringify(body)}`);
  }

  lines.push(`    const ${v}Start = Date.now();`);
  lines.push(`    const ${v} = await request.fetch(${jsStringLiteral(requestUrl(step))}, { ${opts.join(", ")} });`);
  lines.push(`    const ${v}Ms = Date.now() - ${v}Start;`);

  const assertions = step.assertions || [];
  const jsonPathAssertions = assertions.filter((a) => a.type === "json_path");
  if (jsonPathAssertions.length) {
    lines.push(`    const ${v}Body = await ${v}.json().catch(() => null);`);
  }
  const refs = { statusExpr: `${v}.status()`, headerExpr: `${v}.headers()`, timeExpr: `${v}Ms` };

  let jpIndex = 0;
  let usesJsonPath = false;
  for (const assertion of assertions) {
    if (assertion.type === "json_path") {
      usesJsonPath = true;
      const raw = `${v}Jp${jpIndex}`;
      const actual = `${v}Val${jpIndex}`;
      jpIndex += 1;
      lines.push(`    const ${raw} = JSONPath({ path: ${JSON.stringify(assertion.path || "$")}, json: ${v}Body, wrap: true });`);
      if (assertion.operator === "exists") {
        lines.push(`    const ${actual} = ${raw}.length ? ${raw}[0] : undefined;`);
      } else {
        lines.push(`    const ${actual} = ${raw}.length === 1 ? ${raw}[0] : ${raw};`);
      }
      lines.push(operatorExpect(actual, assertion.operator, assertion.expected));
    } else {
      lines.push(renderAssertion(assertion, refs));
    }
  }
  return { lines, usesJsonPath };
}

function renderPlaywright(test) {
  const stepBlocks = (test.steps || []).map((step, i) => renderStep(step, i));
  const usesJsonPath = stepBlocks.some((b) => b.usesJsonPath);
  const vars = collectVariables(test);

  const header = [
    "// Generated by the API Quality Platform — open-source code export.",
    "// You own this code outright; there is no runtime dependency on the platform.",
    "// Run with:  npx playwright test",
    usesJsonPath ? "// Requires:  npm i -D @playwright/test jsonpath-plus" : "// Requires:  npm i -D @playwright/test",
    vars.length ? `// Set these env vars before running: ${vars.join(", ")}` : null,
    ""
  ].filter((l) => l !== null);

  const imports = ["import { test, expect } from \"@playwright/test\";"];
  if (usesJsonPath) imports.push("import { JSONPath } from \"jsonpath-plus\";");

  const bodyLines = stepBlocks.flatMap((b) => b.lines);
  const testName = String(test.name || "exported test").replace(/"/g, '\\"');

  return [
    ...header,
    ...imports,
    "",
    `test("${testName}", async ({ request }) => {`,
    ...bodyLines,
    "});",
    ""
  ].join("\n");
}

/**
 * Export a canonical test definition to runnable open-source code.
 * @param {object} definition - a flattened test definition ({ name, steps, ... }).
 * @param {{ format?: string }} [options]
 * @returns {{ format: string, filename: string, code: string }}
 */
export function exportTest(definition, { format = "playwright" } = {}) {
  if (!EXPORT_FORMATS.includes(format)) {
    throw new Error(`Unsupported export format: ${format}. Supported: ${EXPORT_FORMATS.join(", ")}`);
  }
  const test = migrateTestDefinition(definition);
  if (!test || typeof test !== "object") throw new Error("A test definition object is required.");
  const code = renderPlaywright(test);
  return { format, filename: toFilename(test.name, format), code };
}
