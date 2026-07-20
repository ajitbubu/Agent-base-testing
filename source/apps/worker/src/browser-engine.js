// browser-ui engine (BROWSER_ENGINE_PHASE_A) — drives a real headless Chromium via
// Playwright to execute a browser test: navigate / click / type / waitForVisible with
// element_visible / text / url assertions, capturing a screenshot after each step.
//
// Local execution note: the production design runs this in a per-run Kubernetes pod
// whose NetworkPolicy is the isolation boundary. Locally there is no netpol, so the
// T4 egress denylist (resolveEgressTarget) is applied IN-ENGINE before every
// navigation as the safety control — a hostname that resolves to link-local /
// metadata / a private range is refused before Chromium ever loads it.

import { chromium } from "playwright";
import { resolveEgressTarget } from "../../api/src/egress.js";

const now = () => new Date().toISOString();
const MAX_SHOT_BYTES = 1_500_000; // keep the inlined preview well under a JSON row limit

function interpolate(value, variables) {
  if (typeof value !== "string") return value;
  return value.replace(/\{\{([^}]+)\}\}/g, (_, key) => {
    const resolved = key.trim().split(".").reduce((acc, part) => acc?.[part], variables);
    return resolved === undefined || resolved === null ? `{{${key}}}` : String(resolved);
  });
}

async function runAssertion(page, assertion) {
  const type = assertion.type;
  try {
    if (type === "url") {
      const actual = page.url();
      const passed = assertion.operator === "contains" ? actual.includes(String(assertion.expected)) : actual === assertion.expected;
      return { ...assertion, actual, passed };
    }
    if (type === "element_visible") {
      const visible = await page.locator(assertion.selector).first().isVisible().catch(() => false);
      return { ...assertion, actual: visible, passed: visible === (assertion.expected ?? true) };
    }
    if (type === "text") {
      const actual = (await page.locator(assertion.selector).first().textContent().catch(() => null)) ?? "";
      const passed = assertion.operator === "equals" ? actual.trim() === String(assertion.expected) : actual.includes(String(assertion.expected));
      return { ...assertion, actual: actual.slice(0, 500), passed };
    }
    return { ...assertion, passed: false, error: `unsupported browser assertion ${type}` };
  } catch (error) {
    return { ...assertion, passed: false, error: error.message };
  }
}

// Execute one browser test. `deps` lets tests inject a fake browser/resolver.
export async function executeBrowserTest({ definition, variables = {}, signal }, deps = {}) {
  const launch = deps.launch || (() => chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] }));
  const resolveTarget = deps.resolveTarget || resolveEgressTarget;
  const startedAt = now();
  const vars = { ...(definition.environment || {}), ...variables };
  const steps = [];
  let browser;
  let lastScreenshot = null;

  try {
    browser = await launch();
    const page = await browser.newPage();

    for (const step of definition.steps || []) {
      if (signal?.aborted) throw signal.reason || new Error("Execution canceled");
      const start = Date.now();
      let status = "passed";
      let error;
      const assertions = [];
      try {
        if (step.type === "navigate") {
          const url = interpolate(step.url, vars);
          const scheme = (url.match(/^([a-z][a-z0-9+.-]*):/i)?.[1] || "").toLowerCase();
          if (scheme === "http" || scheme === "https") {
            await resolveTarget(url); // T4 egress guard — refuse metadata/private before load
          } else if (scheme && scheme !== "data" && scheme !== "about") {
            throw new Error(`navigation scheme ${scheme}: is not allowed`);
          }
          await page.goto(url, { waitUntil: step.waitUntil || "load", timeout: step.timeoutMs || 15000 });
        } else if (step.type === "click") {
          await page.locator(interpolate(step.selector, vars)).first().click({ timeout: step.timeoutMs || 10000 });
        } else if (step.type === "type") {
          await page.locator(interpolate(step.selector, vars)).first().fill(interpolate(step.text, vars), { timeout: step.timeoutMs || 10000 });
        } else if (step.type === "waitForVisible") {
          await page.locator(interpolate(step.selector, vars)).first().waitFor({ state: "visible", timeout: step.timeoutMs || 10000 });
        } else {
          throw new Error(`unsupported browser step type ${step.type}`);
        }
        for (const assertion of step.assertions || []) {
          const evaluated = await runAssertion(page, { ...assertion, selector: interpolate(assertion.selector, vars) });
          assertions.push(evaluated);
          if (!evaluated.passed) status = "failed";
        }
      } catch (e) {
        status = "error";
        error = { code: "BROWSER_STEP_FAILED", message: e.message };
      }

      // Screenshot-after: a compressed thumbnail of the page as it stands post-step.
      const shot = await page.screenshot({ type: "jpeg", quality: 40 }).catch(() => null);
      if (shot && shot.length <= MAX_SHOT_BYTES) lastScreenshot = `data:image/jpeg;base64,${shot.toString("base64")}`;

      steps.push({ id: step.id, name: step.name || step.id, type: step.type, status, durationMs: Date.now() - start, assertions, ...(error ? { errors: [error] } : {}), screenshot: lastScreenshot });
      if (status !== "passed" && definition.stopOnFailure !== false) break;
    }
  } finally {
    await browser?.close().catch(() => {});
  }

  const completedAt = now();
  const passed = steps.length > 0 && steps.every((s) => s.status === "passed");
  return {
    status: passed ? "passed" : "failed",
    startedAt,
    completedAt,
    durationMs: new Date(completedAt) - new Date(startedAt),
    steps,
    screenshot: lastScreenshot,
    artifacts: lastScreenshot ? [{ name: "screenshot", type: "image", inlineData: lastScreenshot }] : [],
    summary: { steps: steps.length }
  };
}
