# Web UI Improvement Plan — Real Routes + Focused Dashboard

Status: reviewed via /plan-eng-review. Fixes "confusing UI / nav doesn't navigate /
dashboard missing." Grounded in `source/apps/web`.

## Problem (diagnosis)

The confusion is **information architecture**, not styling:
- The sidebar (14 items) lives INSIDE `app/page.js` (a 483-line client component), so nav can't route. Only 4 real routes exist (`/`, `/status`, `/organization-admin`, `/platform-admin`). 6 nav items have no `href` (dead); 8 are `#anchor` jumps on the same page. The two items users most expect — **Runs** and **Test Suites** — go nowhere.
- There is no dashboard: `/` dumps 27 panels vertically and fires ~35 API calls in one `load()`. The "home" is the kitchen sink.

## Locked decisions (from review)

| Decision | Choice | Why |
|---|---|---|
| Migration | **Incremental strangler** | Lowest blast radius; ship value on PR1; reversible |
| Project selection | **URL `?projectId=`** | Bookmarkable, survives refresh, Next-idiomatic, explicit |
| Data fetching | **`useApi` hook (no new dep)** | Dedupes the REAL repetition (loading/error), boring |
| Tests | **Playwright E2E** + component tests for `useApi`/project logic | Nav/routing is the exact bug class; E2E is the right tool |

## Target architecture

```
app/layout.js ──► <Sidebar> (Next <Link> + usePathname active-state)   [shared chrome]
   │              <ProjectSwitcher> writes ?projectId= into the URL
   │
   ├─ /                    Dashboard    KPI row · recent runs · quick actions (Run test) · health strip
   ├─ /runs                Runs         run history + latest execution + step assertions
   ├─ /tests               Test Suites  inventory + selected test + AI generate
   ├─ /catalog             API Catalog  API defs / OpenAPI import / contracts
   ├─ /environments        Environments env config (stub ok)
   ├─ /quality-lab         Quality Lab  engines · security · perf · graphql · messaging · db · gates · plugins
   ├─ /ai                  AI Workspace generation · review queue · providers · cost · evals · maintenance
   ├─ /governance          Governance   secrets · audit · retention · compliance   (4 nav items → 1 route)
   ├─ /organization-admin  Org Admin    EXISTS
   ├─ /platform-admin      Platform Ops EXISTS
   └─ /settings            Settings     stub

Every route reads projectId from the URL and calls useApi() for ONLY its slice.
```

**Data flow — before vs after:**
```
BEFORE: GET /  ──► load() fires ~35 calls ──► 27 panels (or all-empty on 401)
AFTER:  GET /runs?projectId=p  ──► useApi("/api/projects/p/runs") + latest  ──► scoped, fast
        Dashboard fetches a small summary set (~4 calls), not everything.
```

## The two gaps the outside voice caught (folded in)

### G1 — Shared project selection (the real refactor)
Every slice keys off the current project. Splitting routes without a shared selection = each
route silently re-resolves `project[0]`. **Fix:** project id lives in the URL (`?projectId=`).
- `layout.js` renders a `<ProjectSwitcher>` that reads `/api/projects` once and writes `?projectId=` (defaulting to the first project when absent).
- Every route reads `projectId` via `useSearchParams()` and passes it to `useApi`.
- `<Link>`s in the sidebar preserve the current `?projectId=`.

### G2 — Anchors and routes are mutually exclusive → use a holding-pen route
A bare `<Link href="#secrets">` from another route scrolls to nothing once content leaves `page.js`.
**Corrected strangler mechanic:** PR1 moves the not-yet-migrated 27 panels into a temporary
`/workspace` route (the old monolith body, minus what the Dashboard now shows). Un-migrated nav
items point to `/workspace#secrets` (route + fragment — this works); migrated items point to their
real route. Each later PR peels one section out of `/workspace` and flips its nav target. When
`/workspace` is empty, delete it.

## Migration sequence (strangler)

```
PR1  Foundation + Dashboard            [ships value immediately]
     - app/layout.js: <Sidebar> (Link + usePathname) + <ProjectSwitcher> (?projectId=)
     - components/sidebar.jsx: NAV array + render (one definition, one active impl)
     - lib/api.js + hooks/useApi.js: base URL + auth + res.ok + JSON + {data,loading,error}
     - app/page.js: NEW focused Dashboard (KPIs, recent runs, quick actions, health strip)
     - app/workspace/page.js: the old 27-panel body as the holding pen; nav → /workspace#anchor
     - Playwright bootstrap + nav-journey E2E + Dashboard render/Run-test E2E

PR2  /runs        peel "Latest execution" + run history out of /workspace
PR3  /tests       peel inventory + selected test + AI-generate
PR4  /quality-lab peel engines/security/perf/graphql/messaging/db/gates/plugins
PR5  /ai          peel generation/review/providers/cost/evals/maintenance
PR6  /governance  peel secrets/audit/retention/compliance (4 nav → 1 route)
PR7  /catalog, /environments, /settings (stubs where no data yet)
PR8  delete /workspace once empty
```
Each PR: move a section, flip its nav target from `/workspace#x` to `/x`, add its route E2E, ship.

## Dashboard content (PR1)

The focused landing answers "state of my API quality + what to do next":
- **KPI row:** API tests · Executions (24h) · Latest status · Pass rate · Approved engines.
- **Recent runs:** last 5 with status badge + duration, link to `/runs`.
- **Quick actions:** Run selected test, Generate test (AI), primary CTA.
- **System health strip:** worker/controller/queue status (from `/api/admin/service-health` or `/api/status`).
- NOT the 27 panels.

## Test plan (Playwright E2E + component)

```
E2E (playwright, needs API :4000 up + seed + NEXT_PUBLIC_DEV_AUTH_TOKEN at build):
  - nav journey: click each nav item → correct route + active highlight (THE bug class)
  - each route renders with a dev token (no crash, panels present)
  - ?projectId= carried across navigation; switching project re-scopes data
  - dashboard: "Run selected test" → run appears; 401/empty state shows message not crash
Component (Vitest + RTL — the outside voice's #3, complementary):
  - useApi: loading → data, ok=false → error, empty → empty (no throw)
  - Sidebar active-state given a pathname
```
CI infra the plan MUST add (outside voice #3): a workflow that boots Postgres+Redis, the API,
seeds, injects `NEXT_PUBLIC_DEV_AUTH_TOKEN`, then runs Playwright. Without it E2E is local-only.

## What already exists (reuse, don't rebuild)
- shadcn primitives + `components/console.jsx` (`Panel`, `Metric`, `Row`, `PageMain/PageHeader`, `statusVariant`) — every route composes these.
- `/organization-admin`, `/platform-admin`, `/status` already prove the `PageMain` pattern.
- Panels already grouped by anchor id → clean seams to lift.

## NOT in scope (deferred, with reason)
- **Persona-based IA rethink** (outside voice #5): questioning whether the 6 aspirational nav items should exist at all is a product call → `/plan-ceo-review` / `/plan-design-review`, not this refactor.
- **`/api/dashboard/summary` aggregate endpoint:** the dashboard's ~4 calls are fine; an aggregate is a later perf nicety (TODO).
- **SWR/React Query data layer:** `useApi` is enough for a single-user dev-token app; revisit if caching/revalidation is needed.
- **Real Environments/Settings features:** stubs only; they're placeholders until the backend exists.

## Failure modes (per new codepath)
| Codepath | Failure | Test? | Error handling? | User sees |
|---|---|---|---|---|
| Sidebar `<Link>` active-state | wrong route highlighted | E2E | usePathname exact-match | mislabel (cosmetic) |
| `useApi` on 401 | token missing/expired | E2E + component | ok-check → error state | "Sign in / token" message, not crash |
| Route with no `projectId` | undefined project | E2E | default to first project | dashboard loads default |
| `/workspace#anchor` mid-migration | fragment resolves to nothing | E2E | route+fragment (not bare) | scrolls correctly |
| Empty data (0 runs) | `.map` on empty | component | empty-state component | "No runs yet" |

Critical-gap rule: any failure with no test AND no handling AND silent → block. Current plan has
none (all have a test + handling row above).

## Parallelization (worktrees)
```
Lane A (must be first): PR1 foundation — layout.js, sidebar.jsx, lib/api.js, useApi, dashboard, /workspace, Playwright.
   Everything depends on Lane A (shared layout + nav + useApi).
After A merges, PR2..PR7 are largely independent per route BUT all edit the NAV array in
components/sidebar.jsx (flip one item's target). Flag: serialize the NAV edits or use tiny
per-item commits to avoid conflicts.
   Lane B: /runs      Lane C: /quality-lab     Lane D: /ai
   Lane E: /governance  Lane F: /tests + /catalog + /environments
   All touch components/sidebar.jsx (NAV) → coordinate that one file; route files are conflict-free.
PR8 (delete /workspace) waits for B..F.
```

## Implementation Tasks
Synthesized from this review. P1 blocks the IA fix; P2 same-branch; P3 follow-up.

- [ ] **T1 (P1, human: ~1-2d / CC: ~45min)** — layout/nav — Move sidebar to `app/layout.js` as `components/sidebar.jsx` with Next `<Link>` + `usePathname()` active-state; preserve `?projectId=` on links.
  - Surfaced by: Architecture — sidebar in page.js is why nav can't route.
  - Files: `app/layout.js`, `components/sidebar.jsx`, `app/page.js`
  - Verify: click a nav item → URL changes + item highlights (Playwright)
- [ ] **T2 (P1, human: ~half-day / CC: ~30min)** — state — `?projectId=` in URL + `<ProjectSwitcher>` in layout; routes read via `useSearchParams()`.
  - Surfaced by: Outside voice #1 — shared project selection gap.
  - Files: `components/project-switcher.jsx`, `app/layout.js`, all route pages
  - Verify: switch project → data re-scopes; refresh keeps selection
- [ ] **T3 (P1, human: ~half-day / CC: ~20min)** — data — `lib/api.js` + `hooks/useApi.js` returning `{data, loading, error}`.
  - Surfaced by: Code Quality DRY + Outside voice #4.
  - Files: `lib/api.js`, `hooks/useApi.js`
  - Verify: component test — loading → data, ok=false → error, empty → empty
- [ ] **T4 (P1, human: ~1d / CC: ~45min)** — dashboard — Build focused `/` dashboard (KPIs, recent runs, quick actions, health) + move 27 panels to `/workspace` holding pen.
  - Surfaced by: Architecture — "dashboard missing".
  - Files: `app/page.js`, `app/workspace/page.js`
  - Verify: `/` shows KPIs + recent runs; "Run test" works (E2E)
- [ ] **T5 (P1, human: ~1d / CC: ~30min)** — tests — Bootstrap Playwright + nav-journey/route-render/dashboard E2E; Vitest+RTL for `useApi` + Sidebar; CI workflow (Postgres/Redis/API/seed/token).
  - Surfaced by: Test review — zero tests, nav is the bug class.
  - Files: `playwright.config.js`, `e2e/*.spec.js`, `vitest.config.js`, `.github/workflows/web-e2e.yml`
  - Verify: `npm run test:e2e -w @aqp/web` green
- [ ] **T6..T11 (P2, human: ~1-2d each / CC: ~30-45min each)** — routes — Peel `/runs`, `/tests`, `/quality-lab`, `/ai`, `/governance`, then stubs `/catalog` `/environments` `/settings`, out of `/workspace`; flip each nav target; add per-route E2E.
  - Surfaced by: Architecture — real routes for every nav item.
  - Files: `app/<route>/page.js`, `components/sidebar.jsx` (NAV), `e2e/<route>.spec.js`
  - Verify: nav item → its route renders scoped data (E2E)
- [ ] **T12 (P3)** — cleanup — Delete `/workspace` once empty.
- [ ] **T13 (P3, TODO)** — perf — `/api/dashboard/summary` aggregate endpoint if the dashboard's fan-out matters.

## Dashboard Design Spec (added by /plan-design-review)

Approved visual reference: see **Approved Mockups**. Calibrated to the DataSafeguard shadcn tokens.

### Visual hierarchy (top → bottom)
1. Header: eyebrow · project name · project switcher · primary "Run selected test"
2. **HERO card** (the one visual anchor): latest-run status pill + big pass-rate % + 20-run sparkline + this-week stats (runs/failures/avg/flaky)
3. KPI row: 4 stat tiles — API tests · Executions (24h) · Pass rate · Approved engines
4. Recent runs (5-row list) + Quick actions (Run / Generate / Import) — two columns
5. System-health strip: worker · controller · queue status dots

### Interaction states (Pass 2)
| Feature | Loading | Empty / first-run | Error (401 / 500) | Success |
|---|---|---|---|---|
| Hero | skeleton pill + bar | **onboarding hero** (see below) | inline "Can't reach the API — check your token" + Retry | green PASSED pill + pass-rate |
| KPI tiles | 4 shimmer tiles | `—`, muted | `—` + tooltip | numbers; pass-rate in success green |
| Recent runs | 3 skeleton rows | "No runs yet · Run a test" CTA | "Couldn't load runs" + Retry | 5 rows w/ status badges |
| Quick actions | always enabled | primary CTA emphasized | enabled | — |
| Health strip | gray dots | gray "unknown" dots | red dot + label | green dots |

### Empty / first-run (decision: onboarding hero)
A 0-run project replaces the hero with a warm first-run card: **"Run your first API test"** headline + 3 guided steps (Import OpenAPI · Create a test · Run it) as primary actions; the KPI row and lists stay hidden until data exists. (Design Principle 1 — empty states are features.)

### Responsive (Pass 6)
- **<768px:** sidebar → slide-in drawer (already shipped). Dashboard stacks: hero (full) → KPIs 2×2 → recent runs → quick actions → health (wraps). Touch targets ≥ 44px.

### Accessibility (Pass 6)
- Sparkline carries an `aria-label` text summary ("last 20 runs, 98% passed"); status is never color-only — the badge TEXT (Passed/Failed/Running) conveys it. `<nav>`/`<main>` landmarks; focus-visible rings (shadcn default); project switcher fully keyboard-operable; contrast AA (sidebar verified 6.31:1).

### AI-slop guardrails
No 3-column icon-circle feature grid (KPI tiles are label+number stat tiles). One accent (brand blue), no purple, no emoji, no decorative blobs. Every card earns its place (hero / stat / list / actions).

## Approved Mockups

| Screen | Mockup Path | Direction | Notes |
|--------|-------------|-----------|-------|
| Dashboard | `~/.gstack/projects/api-quality-platform-complete/designs/aqp-dashboard-20260716/dashboard-target.png` | Focused App-UI landing: hero pass-rate + 20-run sparkline, KPI row, recent runs, quick actions, health strip | Rendered in the app's real DataSafeguard tokens (HTML wireframe; AI mockups skipped — no OpenAI key). Empty/first-run = onboarding hero. |

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 1 | CLEAR | 4 issues, 0 critical gaps |
| Design Review | `/plan-design-review` | UI/UX gaps | 1 | CLEAR | score 5/10 → 8/10, 6 decisions added |
| Outside Voice | Claude subagent | Independent 2nd opinion | 1 | issues_found | 5 raised; 2 folded in (project-state, anchor holding-pen) |
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | — |

**CROSS-MODEL:** Eng-review outside voice caught two gaps (shared project selection → `?projectId=`; anchor/route contradiction → `/workspace` holding pen) and upgraded fetch to a `useApi` hook. Design review added the dashboard visual hierarchy, interaction-states table, onboarding empty state, responsive + a11y specs, and an approved mockup.

**VERDICT:** ENG + DESIGN CLEARED — ready to implement, PR1 (foundation + dashboard) first.

NO UNRESOLVED DECISIONS
