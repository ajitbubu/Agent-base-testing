# Browser Test Engine (Phase 2) — System Design

Adding Playwright-driven UI testing — the substrate that makes frontend, visual, and ADA/a11y
testing possible, and makes the Agent Studio's center pane show a real website.

**Status:** proposed. Nothing built. This is the Phase 2 deferred from the agentic CEO review
(`~/.gstack/projects/source/ceo-plans/2026-07-17-agentic-testing-layer.md`). Grounded in a full read
of the execution architecture; file:line references are to `source/`.

## The one-sentence problem

Everything the platform does today assumes a single execution primitive — an **outbound HTTP
`fetch`** — and a security posture of **default-deny egress**. A browser breaks both at once: it
runs a real Chromium process (not a fetch) and it must reach an arbitrary customer website (not a
pre-authorized CIDR). This design is mostly about doing that **without gutting the sandbox** that is
the product's whole trust story.

## Three load-bearing assumptions a browser breaks

| Assumption | Where it lives | Why a browser breaks it |
| --- | --- | --- |
| The runner is `fetch`-only | `apps/worker/src/executor.js` (`executeTest` → `fetchImpl`) | A UI test drives a browser process; nothing spawns/manages Chromium today. |
| The sandbox is `--network=none` / default-deny egress | `execution-providers.js:67` (`--network=none --read-only --cap-drop=ALL`), `validateEgressPolicy:26` (forbids `0.0.0.0/0`) | A browser must load an arbitrary origin; it cannot run network-isolated. |
| The step/assertion schema is HTTP-shaped | `packages/test-schema/src/index.js` (`stepTypes`, `assertionTypes` — frozen enums) | UI steps are navigate/click/type/waitForVisible with element assertions. |

## Requirements

### Functional
- Author + run a browser test: `navigate → interact → assert` against a real site.
- Screenshots (and optionally video/trace) captured as run artifacts.
- Accessibility (axe) and visual-regression checks as first-class assertion/engine types.
- Live viewport in the Agent Studio center pane while a browser test runs.
- The agent can plan/dispatch browser tests, under the same governance spine (auditable autonomy).

### Non-functional
- **The sandbox stays trustworthy.** A browser run reaches only its authorized target, never internal
  services or secrets. No wildcard internet egress in restricted production.
- No regression to the API execution path — browser is additive.
- Screenshots never leak secrets/PII into an artifact store (redaction).

### Constraints (reuse, don't fight)
- Reuse the `TestEngine`/`TestEngineRegistry` SDK (`test-schema:60,72`) and the result envelope,
  which already carries `artifacts[]`/`steps[]`/`findings[]` (`test-schema:89`) — a browser result
  fits the existing shape.
- Reuse `ExecutionArtifact` + integrity + evidence models (`schema.prisma:1788`, `433`).
- Reuse the `authorizedTarget` precedent (`engines.js:17`) the security/perf engines already use.
- **Do not build what exists:** wrap Playwright for driving; integrate `axe-core` (a11y) and a
  screenshot-diff lib / Applitools (visual) rather than writing them.

## High-level design

```text
  Agent / user ─▶ createRun(executionType=BROWSER) ─▶ controller tick
                    (types + defaultEngines + egress policy)     │ capability-match: BROWSER
                                                                 ▼
                                              ┌───────────────────────────────────┐
                                              │  BROWSER worker (NEW type/pool)     │
                                              │  Chromium image, relaxed sandbox    │
                                              │  browser-ui engine: navigate/click/ │
                                              │  type/waitForVisible + axe + visual │
                                              └───────┬───────────────────┬─────────┘
                        artifacts (screenshot/video/trace, redacted)      │ CDP screencast frames
                                    ▼                                     ▼
                        ExecutionArtifact + integrity            WebSocket relay (NEW, DB-bypassing)
                                    │                                     │
                                    ▼                                     ▼
                        evidence bundle / Runs view          Agent Studio center pane (live viewport)
```

## Deep dive

### 1. Capability + engine (three edits + a migration)

`BROWSER` must be added in exactly three places (all closed enums/maps):

1. **Prisma enum `ExecutionType`** (`schema.prisma:2875`). This enum is *also* the column type for
   `WorkerInstance.capabilities`, `ExecutionPool.capabilities`, and `RunnerCapability.capability`, so
   the migration cascades across workers/pools/runners at once.
2. **`createRun` guards** (`execution.js:13-14`): add `BROWSER` to the `types` set and
   `BROWSER: "browser-ui"` to `defaultEngines`.
3. **Controller register whitelist** (`controller/src/server.js:41`) — else a browser worker's
   capability is silently dropped at registration.

The engine itself is a new `TestEngine` (SDK at `test-schema:60`) registered in the browser worker's
registry, plus a seed `TestEngine`/`EngineVersion`/`EngineCapability` row (`seed.js:58`). In
production it must clear the same gate as every engine: `APPROVED` + `PASSED` scan + signed +
immutable `sha256` image digest (`execution.js:44-46`).

### 2. A separate browser worker type (not a bolt-on)

Chromium's memory/CPU profile and the sandbox needs make this a **distinct worker + pool**, not an
addition to the HTTP worker:

- Distinct image with browsers baked in; distinct `resourceProfile` (Chromium needs > 512m and
  `/dev/shm` or `--disable-dev-shm-usage`).
- Registers with `WORKER_CAPABILITIES=browser`; the capability-matched dispatch
  (`execution.js:172`) routes only `BROWSER` runs to it.
- **The isolated `cli.js` (`execute-envelope`) path is HTTP-only today** (`cli.js:9` calls
  `executeTest` directly, bypassing the engine registry). Phase 2a can route browser runs through the
  **shared-worker `POST /execute`** path (which does resolve engines, `server.js:43`) and defer
  teaching `cli.js` to run non-HTTP engines. State that limitation explicitly.

### 3. The sandbox / threat model (the crux — get this wrong and the product's trust story breaks)

Today's posture is default-deny egress at three layers, all of which a browser must relax **only for
its authorized target**:

- **Local Docker:** `--network=none --read-only --cap-drop=ALL --security-opt=no-new-privileges
  --memory=512m` (`execution-providers.js:67`). A browser can't run here at all.
- **Kubernetes NetworkPolicy:** default-deny ingress, egress only to kube-dns + explicit CIDR
  allowlist (`execution-providers.js:31-36`).
- **Validation:** `validateEgressPolicy` forbids `*` / `0.0.0.0/0` / `::/0` in restricted production
  (`execution-providers.js:26`); the effective policy is frozen into the run's
  `ExecutionSnapshot.effectiveEgressPolicy` (`execution.js:96`).

**The rule for the browser pool:** a UI test declares an **authorized target** (reuse the
`requireAuthorizedTarget` precedent, `engines.js:17`). At dispatch, resolve that host to CIDR(s) and
build the run's `egressAllowlist` from *only* those — never `0.0.0.0/0`. So a browser reaches the
site under test and nothing else. The container still runs `--cap-drop=ALL`,
`--security-opt=no-new-privileges`, non-root, ephemeral, no mounted secrets, on a dedicated network
namespace.

**Corrected after the security review (see "Security review" below) — these are CODE requirements,
not product decisions, and are BLOCKING for Phase 2a:**

- **BROWSER runs must be Kubernetes-only (pod-per-run isolation) in Phase 2a.** Per-run egress
  pinning is applied ONLY in the `KUBERNETES` dispatch branch (`execution.js:189`, via
  `buildNetworkPolicy`). `LOCAL_DOCKER` (`execution-providers.js:66`) fixes the container network at
  construction (`--network=<none|bridge>`) and never reads `effectiveEgressPolicy` — so the "pinned
  CIDR" is computed and ignored. Exclude `LOCAL_DOCKER` from `BROWSER` pool selection in
  `createRun` until a Docker-path enforcement primitive (per-run user-defined network + nftables
  keyed to the resolved CIDR) exists. Also force `dispatchIsolated` (pod-per-run) for BROWSER — the
  shared-worker `/execute` path has no per-run container boundary, unacceptable for the one workload
  that runs untrusted, attacker-influenced native code.
- **`validateEgressPolicy` must gain a hard, non-configurable denylist** (`execution-providers.js:24`
  today only rejects literal `*`/`0.0.0.0/0`/`::/0`). Reject link-local/metadata
  (`169.254.0.0/16`, `fd00:ec2::/*`, `100.100.100.200`), all RFC1918 (`10/8`, `172.16/12`,
  `192.168/16`), CGNAT (`100.64/10`), loopback (`127/8`, `::1`), and IPv4-mapped forms
  (`::ffff:169.254.x`) — regardless of `restrictedProduction` and regardless of whether the entry
  came from the pinned target or a declared additional origin. Without this, an attacker-controlled
  DNS answer of `169.254.169.254` for the target host sails through and becomes an allowed egress.
- **Granted CIDRs must be single-address `/32` (or `/128`)**, and resolution must happen immediately
  before dispatch (not at `createRun` time — the two are decoupled by queueing/retry). A `/32` grant
  makes the network layer fail closed on DNS rebinding even if Chromium re-resolves mid-run. Pin
  Chromium to the resolved IP (`--host-resolver-rules`) as belt-and-suspenders.
- **Chromium's own process sandbox is a SECOND relaxation the first draft missed.** In a hardened
  container (cap-drop + no-new-privileges) Chromium's setuid/userns sandbox often fails to init,
  and the common workaround is `--no-sandbox` — which removes renderer isolation for the exact
  workload (arbitrary adversarial pages) that needs it most. Before build: verify unprivileged
  userns actually works with the browser pool's runtime, OR budget for gVisor/Kata-class isolation
  for the browser pool specifically. Do not silently ship `--no-sandbox`.
- **Third-party resources / declared additional origins** (the hardest practical question, no clean
  answer — needs a product call *and* a prototype against real sites): whatever escape hatch is
  chosen, each additional origin MUST go through the identical resolve → denylist → `/32`-pin
  pipeline as the primary target, or it becomes the SSRF bypass of choice.
- **The `authorizedTarget` reuse does NOT bring SSRF protection along.** The security engine's defense
  is `fetch(..., { redirect: "manual" })` (`engines.js:89`); a real browser must follow redirects, so
  the entire SSRF burden shifts to the network denylist above. State this so nobody assumes otherwise.

### 4. Schema extension (edit closed enums)

`stepTypes` and `assertionTypes` are frozen (`test-schema:1,10`), validated by a hardcoded ladder
(`:41-53`), evaluated by `evaluateAssertion` (`executor.js:30`). To add browser support:

- New step types: `navigate`, `click`, `type`, `waitForVisible`, `select`, `scroll` — add to
  `stepTypes` + a validation branch each.
- New assertion types: `element_visible`, `text_content`, `url_equals`, `a11y_violations_max`,
  `visual_match` — add to `assertionTypes` + `evaluateAssertion` logic (these evaluate against
  page/DOM state, not an HTTP response).
- **Gotcha:** `migrateTestDefinition` (`test-schema:15`) infers `type: "http"` only from a
  `.request` field; a browser step with no `.request` gets `type: undefined` and fails validation.
  The authoring UI must set the step `type` explicitly.

### 5. Artifacts + the redaction gap

The model fits (`ExecutionArtifact` `schema.prisma:1788` — `contentType`, `storageKey`, `sha256`,
`redacted`; result envelope already carries `artifacts[]`). Two real gaps:

- **No worker→controller artifact channel.** The only uploader today is the customer-runner path
  (`POST /api/runner-control/artifacts`, `app.js:463`) gated on `req.auth.kind === "runner"`, 10 MB
  cap, and `redacted !== true` rejects unredacted uploads (`runners.js:62`). A shared-worker browser
  engine needs either a new worker artifact channel or small artifacts inlined in the result JSON.
  Video/trace will blow the 10 MB cap — needs object storage + a size bump for those types.
- **Image redaction does not exist, and the `redacted` flag is a self-asserted rubber stamp.**
  `persistArtifact` (`runners.js:62`) requires `input.redacted === true`, but that is a
  *caller-supplied boolean* — `maskingEngine` is JSON-only (recurses object entries; has no concept
  of pixels), so nothing verifies an image was actually redacted. Worse: the evidence bundle
  republishes the flag verbatim (`evidence.js:30`), so an unredacted screenshot of a live page —
  session token, autofilled password — can enter an audit-grade bundle *attested as redacted*, which
  is worse than no redaction. **Requirement:** for any `contentType` other than `application/json`,
  `redacted: true` must NOT be caller-declared — it must be the output of a server-side/at-capture
  masking pass (DOM-selector masking before the screenshot, flagged fields hidden). Until that
  exists, the browser artifact channel must refuse non-JSON uploads outright.
- **Redaction scope is trace + video, not just screenshots.** A login test types the plaintext
  secret via `page.fill`, so it lands in the DOM, screenshots, video, AND the Playwright trace (a zip
  with full request/response bodies + `Authorization`/`Cookie` headers). The existing
  `redactResolvedSecrets` (`secret-runtime.js`) scrubs the *result JSON* only — it can't touch a
  binary trace. The §3/§5 redaction decision must cover trace/video before any of them are retained.

### 6. Live viewport (the Studio center pane)

Today's live updates are **not a stream**: worker → `POST /internal/runs/:runId/progress` → an
`ExecutionEvent` row → `GET /api/test-runs/:runId/events`, which is itself a **1-second DB poll**
(`app.js:377`), and the Studio doesn't even use it — it polls REST every 2s
(`studio/page.js:43`). No `EventSource`/`WebSocket` exists anywhere in `apps/web` (verified).

A live browser viewport needs binary frames at interactive rates — the DB event pipeline can't carry
that. **Build new:** a WebSocket relay. The browser worker holds Chromium's CDP
`Page.screencastFrame` stream and forwards base64 frames over a WebSocket to a gateway; the Studio
opens a WebSocket to that gateway and paints frames into the reserved browser-chrome frame (already
built in `studio/page.js`). Frames bypass the DB entirely. Coarse step-progress (which step, %) can
still ride the existing `ExecutionEvent`/SSE path as an overlay.

**Security (from the review — the WS relay bypasses every existing tenant/audit control):** today's
SSE endpoint enforces tenant scoping by calling `executionService.getRun` →
`requirePermission(RUN_READ, projectId)` before streaming (`app.js:371`). A DB-bypassing WS relay
inherits none of that unless it's rebuilt. And a naive WS auth commonly falls back to a
token-in-URL (leaks to logs/proxies/referrers) because the upgrade request can't carry the bearer
header. **Requirement:** mint a short-lived, single-use **viewer ticket** via an authenticated REST
call that runs the same `requirePermission(RUN_READ, projectId)` check and is scoped to one `runId`;
the relay accepts only that ticket. **Write an audit event on connect** (mirror the
`secretAccessEvent` pattern, `secrets.js:87`) so "who watched this live run" is attributable — the
live viewport carries the same secret/PII risk as a screenshot but, unlike a stored artifact, leaves
no record today. Not a nicety: this is the channel most likely to carry a live-typed credential.

## Build vs integrate

- **Driving:** wrap **Playwright** directly in the engine. Consider **Playwright-MCP** if the agent
  should drive the browser conversationally, but for scripted test steps direct Playwright is
  simpler and has no extra moving part. Recommend direct Playwright for Phase 2a; revisit MCP when
  the agent does exploratory UI testing.
- **Accessibility:** integrate **`axe-core`** (inject, run, collect violations → `a11y_violations_max`
  assertion). Do not write an a11y checker.
- **Visual:** integrate a screenshot-diff lib (`pixelmatch`/`odiff`) for self-hosted, or **Applitools**
  for managed. Do not write visual diffing.

## Phased build order (crawl → walk → run)

- **Phase 2a — headless browser engine, no live view.** New `BROWSER` capability + `browser-ui`
  engine (Playwright, navigate/click/type/waitForVisible), the browser worker + pool with the
  authorized-target egress model, screenshot artifacts (with the redaction decision made), routed
  through **Kubernetes pod-per-run isolation** (NOT the shared-worker `/execute` path, and NOT
  `LOCAL_DOCKER` — see the security review). A browser test runs and is viewable *after* — like any
  other run. This is the smallest thing that makes UI testing real and unblocks the agent testing
  the web tier. Everything hard (the sandbox) is here — and per the review, the mandatory network
  denylist, `/32` pinning, Chromium-sandbox decision, and at-capture redaction are all 2a blockers,
  not later work.
- **Phase 2b — live viewport.** The WebSocket CDP relay → the Studio center pane. Now the pane shows
  the live site (the reference's core), viewport slots into the frame already built.
- **Phase 2c — a11y + visual as engines.** `axe-core` integration (ADA testing) and visual-diff
  (integrate, don't build). Completes the "8 dimensions" the original vision named.

## Trade-offs

- **Shared-worker `/execute` vs teaching `cli.js` the engine registry.** Chosen: shared-worker for
  Phase 2a (it already resolves engines). Cost: browser runs don't get the Docker/K8s per-run
  isolation the `cli.js` envelope path gives API runs — the browser pool's own container isolation
  must carry the weight instead. Revisit for stronger per-run isolation.
- **Pinned-target egress vs open internet.** Chosen: resolve-and-pin the target CIDRs. Cost: pages
  with heavy third-party dependencies may fail to fully load; needs the "declared additional origins"
  escape hatch (§3). The alternative (open egress) is a non-starter — it's the exact thing
  `validateEgressPolicy` forbids and the reason the platform is trustworthy.
- **Direct Playwright vs Playwright-MCP.** Chosen: direct for scripted steps. MCP is the better fit
  only for agent-driven exploratory testing, which is later.
- **Screenshots now vs redaction first.** Do NOT ship arbitrary-page screenshots before the redaction
  decision. A leaked-secret screenshot in an audit-grade evidence store is exactly the failure this
  product exists to prevent.

## What I'd revisit as it grows
1. **The third-party-resource egress problem** (§3) is the practical blocker and has no clean answer —
   it needs a product call, and it's worth prototyping against 3-4 real customer sites before
   committing to a policy.
2. **Video/trace storage** — the 10 MB inline cap forces object storage; design that when 2a's
   screenshots prove out.
3. **Image redaction depth** — DOM-selector masking before capture vs post-hoc blur vs opt-in only.
4. **`cli.js` isolated path for browser** — if shared-worker isolation proves insufficient.
5. **Agent + browser under the spine** — once 2a exists, the agentic orchestrator can dispatch
   `BROWSER` runs with zero new orchestration code (it already dispatches by `executionType`), which
   is the real payoff: auditable autonomous UI testing that no incumbent has.

## Security review (folded in)

Reviewed by the `security-auditor` subagent against the referenced code; the two CRITICALs were
verified by hand. The first draft framed two *code holes* as *product decisions* — corrected above.

| # | Severity | Finding (must resolve before 2a build) |
| --- | --- | --- |
| 1 | Critical | Per-run CIDR pinning is enforced ONLY in the Kubernetes branch (`execution.js:189`); `LOCAL_DOCKER` ignores `effectiveEgressPolicy`. → BROWSER is K8s-only in 2a; exclude LOCAL_DOCKER in `createRun` pool selection. |
| 2 | Critical | `validateEgressPolicy` has no RFC1918/link-local/metadata/loopback denylist (`execution-providers.js:24`). → add a hard, non-configurable denylist; a rebinding DNS answer of `169.254.169.254` currently passes. |
| 3 | High | Hardened container likely forces Chromium `--no-sandbox` (renderer isolation off) for exactly the adversarial workload that needs it. → verify userns or budget gVisor/Kata. |
| 4 | High | `redacted` is a self-asserted boolean, unverifiable for images, republished into evidence bundles (`runners.js:62`, `evidence.js:30`). → server-side/at-capture masking; refuse non-JSON until then. |
| 5 | High | Live-viewport WS relay bypasses the `getRun`→`requirePermission` tenant check and has no audit. → viewer-ticket auth + connect audit event; no token-in-URL. |
| 6 | Medium | DNS-pin mechanism + resolve/dispatch timing unspecified. → resolve immediately pre-dispatch; grant `/32`. |
| 7 | Medium | "Declared additional origins" escape hatch must share the primary target's resolve→denylist→pin pipeline. |
| 8 | Medium | Redaction scope must include trace/video, not just screenshots. |
| 9 | Medium | Shared-worker path for BROWSER should be a blocking 2a fix (require isolated dispatch), not a "revisit". |
| 10 | Low | IPv6 needs the same denylist once #2 exists. |
| 11 | Low | `authorizedTarget` reuse does NOT bring the redirect-based SSRF defense (a browser must follow redirects). |

**Net:** the design's shape holds, but the sandbox relaxation was under-specified in ways that would
have shipped real holes. Findings 1, 2, 4, 5 are now mandatory pre-build requirements written into
the sections above, not open questions.

## Connections
- **Agent Studio** (`apps/web/app/studio/page.js`): the center pane's browser-chrome frame is already
  built and reserved; 2b's viewport slots in with no layout change.
- **Agentic Phase 1** (`docs/AGENTIC_PHASE1_EXECUTION_PLAN.md`): the orchestrator dispatches by
  `executionType`, so it drives browser runs for free once the engine exists.
