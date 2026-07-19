import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exportTest, EXPORT_FORMATS } from "../src/test-export.js";

const httpTest = {
  name: "Get todo #1",
  steps: [
    {
      id: "s1",
      name: "fetch todo",
      type: "http",
      request: { method: "GET", url: "{{baseUrl}}/todos/1", headers: { Authorization: "Bearer {{token}}" } },
      assertions: [
        { type: "status", operator: "equals", expected: 200 },
        { type: "json_path", path: "$.id", operator: "equals", expected: 1 },
        { type: "json_path", path: "$.tags", operator: "exists" },
        { type: "header", name: "Content-Type", operator: "contains", expected: "json" },
        { type: "response_time", operator: "less_than", expected: 2000 }
      ]
    }
  ]
};

test("exports a valid, syntactically-correct Playwright spec", () => {
  const out = exportTest(httpTest);
  assert.equal(out.format, "playwright");
  assert.equal(out.filename, "get-todo-1.spec.js");
  assert.match(out.code, /import \{ test, expect \} from "@playwright\/test"/);
  // json_path assertion present → JSONPath import pulled in
  assert.match(out.code, /import \{ JSONPath \} from "jsonpath-plus"/);
  assert.match(out.code, /await request\.fetch\(/);

  // The generated file must actually parse as JS.
  const dir = mkdtempSync(join(tmpdir(), "aqp-export-"));
  const file = join(dir, out.filename);
  writeFileSync(file, out.code);
  assert.doesNotThrow(() => execFileSync(process.execPath, ["--check", file]));
});

test("assertion operators mirror the executor's compare() semantics", () => {
  const { code } = exportTest(httpTest);
  assert.match(code, /expect\(s1\.status\(\)\)\.toStrictEqual\(200\)/);              // equals
  assert.match(code, /expect\(Number\(s1Ms\)\)\.toBeLessThan\(Number\(2000\)\)/);    // less_than
  assert.match(code, /expect\(String\(s1\.headers\(\)\["content-type"\]\)\)\.toContain\(String\("json"\)\)/); // header contains
  // json_path exists uses the length-guard unwrap, matching evaluateAssertion
  assert.match(code, /s1Jp1\.length \? s1Jp1\[0\] : undefined/);
});

test("{{variables}} become process.env references, never baked-in values", () => {
  const { code } = exportTest(httpTest);
  assert.match(code, /\$\{process\.env\.BASEURL \?\? ""\}/);
  assert.match(code, /\$\{process\.env\.TOKEN \?\? ""\}/);
  assert.match(code, /Set these env vars before running: BASEURL, TOKEN/);
  assert.doesNotMatch(code, /Bearer Bearer/); // no double substitution
});

test("unsupported step types are flagged, never silently dropped", () => {
  const { code } = exportTest({
    name: "mixed",
    steps: [
      { id: "s1", type: "http", request: { method: "GET", url: "https://x.test" } },
      { id: "s2", type: "database", queryTemplateId: "q1" }
    ]
  });
  assert.match(code, /\[unsupported\] step type "database"/);
});

test("graphql step is rendered as a POST with a query body", () => {
  const { code } = exportTest({
    name: "gql",
    steps: [{ id: "s1", type: "graphql", request: { url: "https://x.test/graphql" }, query: "{ me { id } }", assertions: [] }]
  });
  assert.match(code, /method: "POST"/);
  assert.match(code, /"query":"\{ me \{ id \} \}"/);
});

test("rejects unknown formats", () => {
  assert.throws(() => exportTest(httpTest, { format: "cypress" }), /Unsupported export format/);
  assert.deepEqual(EXPORT_FORMATS, ["playwright"]);
});
