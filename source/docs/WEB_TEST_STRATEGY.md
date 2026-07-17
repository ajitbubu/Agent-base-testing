# Web Test & CI Architecture — System Design

The test strategy for `apps/web`, and how it runs in CI. Closes the pending items from
[UI_IMPROVEMENT_PLAN.md](UI_IMPROVEMENT_PLAN.md) T5: the component-test tier that was never built, the
E2E coverage gaps, and the unproven CI workflow.

**Status:** proposed. The Playwright layer and the CI scaffold already exist and work (4 specs, all green
against a live stack). This design fills the tier below them and hardens the pipeline.

## 1. Requirements

### What we're actually protecting

The UI refactor's whole reason for existing was **"nav doesn't navigate, dashboard missing."** The tests
exist to stop that class of bug from coming back, plus the failure modes the plan's own matrix named. So the
requirements are not "test everything" — they are "guard the bugs this app actually has."

### Functional

| # | Requirement | Why |
| --- | --- | --- |
| F1 | Pure logic (`useApi`, `useProjectId`, `Sidebar` active-state) tested without a browser or a running API | Fast feedback; these are where the real branching lives |
| F2 | Every nav item reaches its route and preserves `?projectId=` | The original bug (already covered) |
| F3 | Switching project **re-scopes** data, not just preserves the id | The "real refactor" (G1); currently untested |
| F4 | Run-a-test flow works end to end from the UI | The one write path; only manually verified today |
| F5 | 401 / expired-token renders a message, not a crash or a silent empty page | You hit this live yesterday; nothing guards it |
| F6 | The whole thing runs in CI on every PR that touches web or api | Otherwise all of the above is local-only |

### Non-functional

| # | Requirement | Target |
| --- | --- | --- |
| N1 | Component-tier speed | full unit run < 5s, no network, no DB |
| N2 | E2E determinism | zero flakes across 10 consecutive CI runs |
| N3 | CI wall-clock | < 8 min p50 (unit + build + boot + e2e) |
| N4 | Signal quality | a red build means a real regression, not a timing fluke |
| N5 | No new heavy dependency | reuse Playwright; add only a unit runner |

### Constraints

- **Reuse the existing seams.** `apiFetch` centralizes fetch+auth+ok-check ([lib/api.js](../apps/web/lib/api.js));
  `useApi` centralizes loading/error ([hooks/useApi.js](../apps/web/hooks/useApi.js)). Tests mock at these
  seams, not at `global.fetch` scattered across components.
- **The rest of the monorepo tests with `node --test`** (api, controller, worker, runner). The web tier
  should not fork the toolchain gratuitously — but see the Vitest-vs-node:test trade-off in §5, it's not clear-cut.
- **Dev-token auth model.** The app authenticates via a build-time-inlined `NEXT_PUBLIC_DEV_AUTH_TOKEN`. This
  shapes both the 401 test (F5) and a real CI pitfall (§4).
- The CI scaffold ([web-e2e.yml](../.github/workflows/web-e2e.yml)) already exists and is well-built. This
  design hardens it, it does not replace it.

### Non-goals

- No visual-regression / screenshot-diff testing. High flake, low value for a dev-token internal tool.
- No cross-browser matrix. Chromium only, matching the existing config.
- No testing of the stub routes (`/environments`, `/settings`) beyond "renders without crashing" — there's
  no behavior there yet.
- No API-contract testing from the web side; the api workspace owns its own contract tests.

## 2. High-level design — the pyramid

```text
        ╱╲          E2E (Playwright, real stack)        ~8-12 specs
       ╱  ╲         nav · project-switch · run-flow · 401 · per-route render
      ╱────╲
     ╱      ╲       Component (Vitest + RTL, jsdom)     ~15-20 tests
    ╱        ╲      useApi · useProjectId · Sidebar · OnboardingHero · error states
   ╱──────────╲
  ╱            ╲    (no separate "unit" tier — the logic lives in hooks/components)
 ╱______________╲
```

Two tiers, deliberately. There is no third pure-unit tier because the web app has almost no
framework-free logic — the branching lives *inside* hooks and components, so RTL is the right altitude for it.

**What goes where — the dividing line:**

| Concern | Tier | Why not the other tier |
| --- | --- | --- |
| `useApi`: loading→data, ok=false→error, empty, abort-on-unmount | Component | No browser needed; mocking `apiFetch` is instant. E2E would be 100× slower for the same assertion. |
| `useProjectId`: URL param wins, else first project, else "" | Component | Pure resolution logic. |
| `Sidebar`: correct item marked `aria-current` for a pathname | Component | Render + query, no navigation. |
| `OnboardingHero` vs KPI hero given 0 vs N runs | Component | Conditional render; the plan calls empty states "features". |
| 401 renders a message | **Component first, E2E second** | Component proves the *component* handles it; E2E proves the *real 401* reaches it. Both, because the seam and the wire can each break independently. |
| Nav journey, project-switch re-scope, run-flow | E2E | Needs real routing, real URL, real API. Un-mockable at the component tier without testing a fiction. |

The rule: **if mocking the dependency would mean asserting on your own mock, it belongs in E2E.** Nav and
data-scoping are exactly that — mock the router and the fetch and you've proven nothing.

## 3. Deep dive

### 3.1 Component tier (the missing layer)

Add `vitest` + `@testing-library/react` + `jsdom` to `apps/web`. New script: `"test": "vitest run"`.

**`useApi` — mock at the `apiFetch` seam, never `global.fetch`:**

```js
import { renderHook, waitFor } from "@testing-library/react";
import { vi } from "vitest";
import * as api from "@/lib/api";
import { useApi } from "@/hooks/useApi";

test("loading → data", async () => {
  vi.spyOn(api, "apiFetch").mockResolvedValue([{ id: "p1" }]);
  const { result } = renderHook(() => useApi("/api/projects"));
  expect(result.current.loading).toBe(true);
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.data).toEqual([{ id: "p1" }]);
});

test("ok=false → error, data falls back", async () => {
  vi.spyOn(api, "apiFetch").mockRejectedValue(Object.assign(new Error("Request failed (401)"), { status: 401 }));
  const { result } = renderHook(() => useApi("/api/projects", { fallback: [] }));
  await waitFor(() => expect(result.current.error).toBeTruthy());
  expect(result.current.data).toEqual([]);        // fallback preserved on error
  expect(result.current.error.status).toBe(401);
});

test("enabled:false holds off and never fetches", () => {
  const spy = vi.spyOn(api, "apiFetch");
  const { result } = renderHook(() => useApi("/api/x", { enabled: false }));
  expect(result.current.loading).toBe(false);
  expect(spy).not.toHaveBeenCalled();
});

test("aborts in-flight request on unmount", async () => {
  let sawAbort = false;
  vi.spyOn(api, "apiFetch").mockImplementation((_p, { signal }) =>
    new Promise((_, reject) => signal.addEventListener("abort", () => { sawAbort = true; reject(Object.assign(new Error("aborted"), { name: "AbortError" })); })));
  const { unmount } = renderHook(() => useApi("/api/slow"));
  unmount();
  await waitFor(() => expect(sawAbort).toBe(true));
});
```

The abort test matters: `useApi` wires an `AbortController` and swallows `AbortError`. A regression there
causes "setState after unmount" warnings and, on fast route switches, stale data flashing — invisible until
someone clicks quickly. This is the kind of bug component tests catch and E2E rarely does.

**`useProjectId`** — wrap with a `next/navigation` mock for `useSearchParams`; assert the three-way fallback.

**`Sidebar`** — render at a given pathname (mock `usePathname`), assert exactly one `aria-current="page"`.
This is F2's logic half; the E2E covers the navigation half.

**`OnboardingHero` gate** — render the dashboard's hero region with `runs: []` → expect "Run your first API
test"; with `runs: [...]` → expect the pass-rate hero. Guards the empty-state decision the design review
locked.

### 3.2 E2E tier (extend, don't rebuild)

Keep `nav.spec.js` (it's good). Add three specs for the named gaps:

**`project-switch.spec.js` (F3)** — the "real refactor" guard:

```js
test("switching project re-scopes the dashboard data", async ({ page }) => {
  await page.goto("/?projectId=project-demo");
  await expect(page.getByRole("heading", { name: "Demo API Project" })).toBeVisible();
  // switch via the project combobox in the header
  await page.getByRole("combobox", { name: /project/i }).selectOption({ label: "Users Service" });
  await expect(page).toHaveURL(/projectId=/);
  await expect(page.getByRole("heading", { name: "Users Service" })).toBeVisible();
  // and the KPI/runs region reflects the new project, not the old one
});
```

This needs a **second seeded project**. Today only `project-demo` is seeded; the CI seed must add a second
one (or the test creates it via API in a `beforeAll`) or there is nothing to switch *to*. Flagged in §6.

**`run-flow.spec.js` (F4)**:

```js
test("Run selected test creates a run that appears in Recent runs", async ({ page }) => {
  await page.goto("/?projectId=project-demo");
  await page.getByRole("button", { name: "Run selected test" }).first().click();
  // the run is async (202 → queued → passed); assert it surfaces, allowing for execution time
  await expect(page.getByText(/just now|PASSED/i).first()).toBeVisible({ timeout: 15_000 });
});
```

The timeout is deliberate — the run goes through the real queue and HTTP worker (~200ms here, slower in CI).
This is the one spec whose timing must be tuned against real CI, not local.

**`auth-error.spec.js` (F5)** — the one that guards yesterday's failure:

```js
test("an invalid token shows a message, not a blank or crashed page", async ({ page }) => {
  // override the baked-in token with a garbage one for this context
  await page.route("**/api/**", (route) => route.fulfill({ status: 401, body: '{"error":"unauthorized"}' }));
  await page.goto("/?projectId=project-demo");
  await expect(page.getByText(/token|sign in|can't reach the API/i)).toBeVisible();
  // and specifically NOT a silent empty dashboard masquerading as a real one
});
```

**Per-route render (F, cheap)** — a data-driven loop over all 11 routes asserting each renders its header
with a dev token and throws no console error. One spec, eleven assertions, catches "route added but crashes".

### 3.3 Test data strategy

E2E runs against real seeded data — that's the point, and it's why these tests are trustworthy. Two rules:

1. **Read-only assertions tolerate accumulation.** "Recent runs shows ≥1 passed run" survives re-runs;
   "shows exactly 5 runs" does not. Write assertions against invariants, not counts.
2. **The run-flow test mutates.** It creates a run every execution. That's fine against an ephemeral CI
   database (fresh Postgres service container per run) but would pollute a shared one. CI already uses a
   throwaway container, so this is safe today; document it so nobody points E2E at a shared env.

The second seeded project (for F3) goes in `seed.js` behind the existing idempotent `upsert` pattern, so it's
safe to re-run and appears in both local dev and CI.

## 4. CI pipeline

The existing `web-e2e.yml` is genuinely good — it boots the full stack, disables the `LOCAL_DOCKER` pool
(the routing gotcha), generates a browser token, waits on health, seeds a run, and uploads the Playwright
report on failure. I verified the health URLs it waits on (`:4000/health`, `:4100/health`) actually return
200. Three changes:

**Add a fast component-tier job that gates the slow E2E job:**

```yaml
jobs:
  web-unit:                       # ~1 min, no services
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20, cache: npm, cache-dependency-path: source/package-lock.json }
      - run: npm ci
        working-directory: source
      - run: npm run test -w @aqp/web        # vitest run
  e2e:
    needs: web-unit                          # don't spend 8 min booting a stack if a hook test is red
    # ... existing job unchanged ...
```

Fail-fast: a broken `useApi` should cost 1 minute, not 8. The pyramid's shape should be the pipeline's shape.

**The dev-token / Next.js pitfall — the highest-risk thing in the pipeline.** `NEXT_PUBLIC_*` vars are
**inlined at build time**. The scaffold sets `NEXT_PUBLIC_DEV_AUTH_TOKEN` into `$GITHUB_ENV`, then runs
`npm run dev`. This works *only because dev mode reads env lazily.* The moment CI switches to a
production-like `next build && next start` (which it should, for realism and speed), the token must be
present **before `next build`**, or every request 401s and every E2E fails identically to yesterday's bug.
This is a real trap; the fix is to generate the token before the build step and never after. Called out in §6.

**Determinism (N2/N4).** `retries: 1` is set locally-0/CI-1, which papers over flakes. Keep it for now but
treat any spec that needs the retry as a bug to fix, not a cost of doing business — log which specs retried
(Playwright reports this) and drive it to zero. A suite that's green only on retry is a suite that will be
red when it matters.

## 5. Trade-offs

**Vitest vs `node:test` for the component tier.** The rest of the monorepo uses `node:test`. Consistency
argues for it. But RTL + jsdom integration, ESM + JSX transform, and `next/navigation` mocking are all
first-class in Vitest and fiddly in `node:test` (which has no built-in DOM, no transform, no module-mock
ergonomics). Chosen: **Vitest, scoped to `apps/web` only.** The web tier already runs a different toolchain
(Next, not plain node), so the "one test runner" ship has sailed for this workspace specifically. Cost: a
second runner to learn; mitigated by it being the de-facto standard for React and needing near-zero config.

**RTL component tests vs. more E2E.** Could skip the component tier and test everything through Playwright.
Rejected: E2E for `useApi`'s abort logic would be slow, flaky, and indirect — you'd be asserting on a
symptom three layers from the cause. Component tests are 100× faster and point at the exact broken line. The
cost of the tier is ~15 tests and one dependency; the cost of *not* having it is every logic bug surfacing
as a mysterious E2E flake.

**Real stack E2E vs. mocked-API E2E.** Playwright can mock all API responses (`page.route`) and skip the
whole backend boot. Rejected as the default: the entire value of these E2E tests is that nav, project
scoping, and the run-flow work against the *real* API contract — mock it and you're testing a fiction that
drifts from the backend silently. Exception: the 401 test *does* use `page.route`, because forcing a 401 from
a healthy backend is the cleanest way to inject that state. Mock the failure you can't easily provoke; use
the real thing for everything else.

**`next build` vs `npm run dev` in CI.** Dev mode is what the scaffold uses and it works. Production build is
faster to serve, closer to reality, and catches build-time errors (bad imports, RSC boundaries) that dev
tolerates. Chosen direction: **move to `next build && next start`** — but only *with* the env-timing fix
above, since getting it wrong reproduces the exact 401 bug. Until then, dev mode is the safer default.

**Screenshot/visual regression.** Excluded. For a dev-token internal console it's high-maintenance (every
intentional style change churns baselines) for low value. Reconsider only if a customer-facing surface with a
committed visual spec emerges.

## 6. What I'd revisit as this grows

1. **Second seeded project is a prerequisite, not a nicety.** F3 (project-switch) literally cannot be tested
   with one project. This blocks the highest-value new spec, so it's first.
2. **The `next build` env-timing fix** (§4) is the one CI change that can silently reproduce yesterday's
   401 bug. Do it deliberately and verify the first real run, or stay on dev mode.
3. **The run-flow spec's timing** (§3.2) is the only genuinely CI-tunable value here. Expect to adjust its
   timeout once on the first real CI run — the scaffold's own comment already anticipates this.
4. **Flake budget.** Set an explicit rule: any spec that passes only on retry gets fixed or quarantined
   within a sprint. Silent retry-tolerance is how E2E suites rot into "always yellow, nobody trusts them".
5. **Coverage thresholds** on the component tier once it exists — but gated on *branches*, not lines, and
   only on `hooks/` and `lib/`, the places with real logic. A line-coverage gate on presentational JSX just
   produces assertion-free "it renders" tests, which the plan's own AI-slop guardrails warn against.
6. **When a real data layer arrives** (SWR/React Query, deferred in the UI plan), the `useApi` component
   tests become the regression net that lets you swap it safely. That's the payoff for building the tier now.

## 7. Summary

Two tiers: **Vitest+RTL** for the logic that lives in hooks and components (the missing layer), **Playwright**
for nav, project-scoping, run-flow, and auth-error (extend the 4 specs that already pass). CI runs the fast
tier as a gate before the slow one. The single most important line in this document: the `NEXT_PUBLIC` token
is inlined at build time, so if CI ever moves to `next build`, the token must exist before the build — get
that wrong and you rebuild yesterday's outage in the pipeline.
