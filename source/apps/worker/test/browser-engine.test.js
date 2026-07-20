import test from "node:test";
import assert from "node:assert/strict";
import { executeBrowserTest } from "../src/browser-engine.js";

// The browser-ui engine, exercised with an injected fake browser + resolver so the
// step machinery, assertions, screenshot capture, and the T4 egress guard are all
// covered without launching a real Chromium. (A real-Chromium smoke is run
// separately during development per D5.)

function fakePage({ visible = true, text = "Example Domain", url = "https://example.com/" } = {}) {
  const calls = [];
  return {
    calls,
    async goto(u) { calls.push(["goto", u]); this._url = u; },
    url() { return this._url || url; },
    locator() {
      return { first: () => ({
        async click() { calls.push(["click"]); },
        async fill(v) { calls.push(["fill", v]); },
        async waitFor() { calls.push(["waitFor"]); },
        async isVisible() { return visible; },
        async textContent() { return text; }
      }) };
    },
    async screenshot() { return Buffer.from("jpegbytes"); }
  };
}

function fakeBrowser(page) {
  return { async newPage() { return page; }, async close() {} };
}

test("executes navigate/type/click/waitForVisible and captures a screenshot", async () => {
  const page = fakePage();
  const result = await executeBrowserTest(
    { definition: { steps: [
      { id: "nav", type: "navigate", url: "https://example.com", assertions: [{ type: "element_visible", selector: "h1", expected: true }, { type: "text", selector: "h1", operator: "equals", expected: "Example Domain" }, { type: "url", operator: "contains", expected: "example.com" }] },
      { id: "typ", type: "type", selector: "#q", text: "hello" },
      { id: "clk", type: "click", selector: "#go" },
      { id: "wv", type: "waitForVisible", selector: "#r" }
    ] } },
    { launch: async () => fakeBrowser(page), resolveTarget: async () => ["93.184.216.34"] }
  );
  assert.equal(result.status, "passed");
  assert.deepEqual(result.steps.map((s) => s.status), ["passed", "passed", "passed", "passed"]);
  assert.equal(result.steps[0].assertions.every((a) => a.passed), true);
  assert.match(result.screenshot, /^data:image\/jpeg;base64,/);
  assert.deepEqual(page.calls[0], ["goto", "https://example.com"]);
  assert.deepEqual(page.calls[1], ["fill", "hello"]);
});

test("a failing assertion marks the step failed", async () => {
  const page = fakePage({ text: "Wrong" });
  const result = await executeBrowserTest(
    { definition: { steps: [{ id: "nav", type: "navigate", url: "https://example.com", assertions: [{ type: "text", selector: "h1", operator: "equals", expected: "Example Domain" }] }] } },
    { launch: async () => fakeBrowser(page), resolveTarget: async () => ["93.184.216.34"] }
  );
  assert.equal(result.status, "failed");
  assert.equal(result.steps[0].status, "failed");
});

test("[CRITICAL] the T4 egress guard blocks navigation to a denied target", async () => {
  const page = fakePage();
  // Real resolveEgressTarget: a metadata IP literal must throw before goto.
  const result = await executeBrowserTest(
    { definition: { steps: [{ id: "nav", type: "navigate", url: "http://169.254.169.254/latest/meta-data/" }] } },
    { launch: async () => fakeBrowser(page) } // real resolveEgressTarget
  );
  assert.equal(result.status, "failed");
  assert.equal(result.steps[0].status, "error");
  assert.match(result.steps[0].errors[0].message, /disallowed/);
  assert.equal(page.calls.find((c) => c[0] === "goto"), undefined, "goto must never be called");
});

test("a file: navigation scheme is refused", async () => {
  const page = fakePage();
  const result = await executeBrowserTest(
    { definition: { steps: [{ id: "nav", type: "navigate", url: "file:///etc/passwd" }] } },
    { launch: async () => fakeBrowser(page) }
  );
  assert.equal(result.steps[0].status, "error");
  assert.match(result.steps[0].errors[0].message, /scheme file: is not allowed/);
});
