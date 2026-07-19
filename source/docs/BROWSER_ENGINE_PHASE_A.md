# Browser Engine — Phase A Execution Plan (eng-reviewed)

The buildable execution plan for the minimum-feature, full-security-floor browser preview. Locks
the architecture the CEO plan (`~/.gstack/.../2026-07-18-browser-testing-studio.md`) routed here,
with the eng-review decisions and the outside-voice corrections folded in.

**Status:** proposed, eng-reviewed. Nothing built. The outside voice verdict on the first draft was
"not shippable as written" — the corrections below are why. File:line refs are to `source/`.

## Locked decisions

| # | Decision | Correction folded in |
| --- | --- | --- |
| D1 | **Dedicated browser-worker image, launched as a per-run K8s job** (entrypoint resolves `browser-ui`, runs one test, exits → pod-per-run isolation). | **`buildKubernetesJob` MUST gain a `command`/entrypoint param** — today it hardcodes `command:["node","src/cli.js"],args:["execute-envelope"]` (`execution-providers.js:46`), which overrides the image ENTRYPOINT. So the provider changes (not `cli.js`, not shared `/execute`). |
| D2 | **Screenshot exits via a stdout SENTINEL-FRAMED result** (BEGIN/END delimiter) carrying status + steps + a `<32KB` compressed thumbnail; the controller extracts the frame. | The pod is sealed — `buildNetworkPolicy` only wires `egressAllowlist`; `artifactEndpoints`/`controlPlaneEndpoints` are parsed but **unused** (`execution-providers.js:35`), so stdout is the ONLY exit. And `result()` reads `split("\n").at(-1)` (`:60`) — Chromium's merged stderr breaks "last line," so a **sentinel frame is mandatory**, not a size fix. A `BROWSER` branch in `persistDomainResult` (`execution.js:233`) stores the thumbnail in `testRun.result`. |
| D3 | **Editable steps save through the existing human `saveTest`** (TEST_WRITE + `validateTestDefinition`, extended for browser step types), attributed to the editing user. | No new write primitive — preserves the write-boundary invariant. |
| D4 | **Sandbox floor (BLOCKING):** hard egress denylist + `/32`-pin. | Denylist must be **applied to the dispatch-time RESOLVED IP**, not just createRun policy CIDRs (DNS rebinding). Must include **IPv6** (`::1`, `fc00::/7`, `fe80::/10`, IPv4-mapped `::ffff:169.254.x`, `fd00:ec2::`) + CGNAT `100.64/10`. Snapshot immutability: the resolved `/32` is a **dispatch-time audit record on the attempt**, not a mutation of the frozen `effectiveEgressPolicy` (`execution.js:88,189`). |
| D5 | **Engine `execute()` tested against a real headless Chromium + a local fixture page** (mock only the egress layer, never the DOM). | — |
| D6 | **Per-run pod + pre-pulled Chromium image** (DaemonSet); no warm pool. | **Real Chromium resource profile required:** `--disable-dev-shm-usage` (or a sized shm volume — the current 64Mi in-memory tmpfs + `readOnlyRootFilesystem` OOM-crashes Chromium), memory limit ~1Gi (512Mi too low). `--no-sandbox` is forced by cap-drop/no-new-privs, so **the pod + seccomp + the `/32` netpol are the entire isolation boundary** — which makes D4's tight egress load-bearing, not optional. |

## The migration + wiring cascade (bigger than "extend the validator")

Adding `BROWSER` touches, at minimum:
- `ExecutionType` **Prisma enum** (`schema.prisma`) — a migration; cascades to `WorkerInstance`/
  `ExecutionPool`/`RunnerCapability` capability columns. Use the diff→execute→resolve workflow
  (repo's migrate-drift hazard; `.claude/rules/testing.md`).
- `types` + `defaultEngines` (`execution.js:13-14`) and the **controller register whitelist**
  (`controller/server.js:41`) — all three reject `BROWSER` today.
- A seeded **browser `ExecutionPool`** (K8s provider) — pool assignment matches
  `capabilities: { has: executionType }` (`execution.js:85`).
- **Feature-flag/entitlement + metering `BROWSER` branches** (`execution.js:51-58,251`) — browser
  compute is expensive; it needs its own meter.
- **Step-type scoping:** browser step types go in the SHARED `test-schema` (`stepTypes`,
  `:10`). Without scoping, a browser step run as `FUNCTIONAL` hits `PLUGIN_ADAPTER_REQUIRED`
  (`engines.js:38`) — a confusing runtime failure. The validator must reject a browser step in a
  non-browser test **at authoring**, and vice versa.

## Architecture

```text
 agent / user ─▶ createRun(BROWSER) ─▶ controller tick ─┐ capability-match: BROWSER pool (K8s)
                                                         ▼
                       dispatchIsolated: resolve target host → /32 (IPv4+IPv6),
                       re-apply denylist to the RESOLVED IP, record it on the attempt,
                       buildKubernetesJob({ command: browser-worker entrypoint, resources: chromium })
                                                         ▼
                       ┌──────────────────────────────────────────────┐
                       │  browser-worker POD (one run, then exits)      │
                       │  cap-drop ALL, non-root, seccomp, netpol=/32   │
                       │  Chromium --no-sandbox --disable-dev-shm-usage │
                       │  browser-ui engine: navigate/click/type/…      │
                       │  stdout: <<<AQP-RESULT>>>{status,steps,thumb}<<<END>>>
                       └───────────────────┬──────────────────────────┘
                          controller result() extracts the SENTINEL frame (ignores Chromium stderr)
                                            ▼
                       persistDomainResult BROWSER branch → testRun.result (thumb) + metering
                                            ▼
                       Studio: screenshot-after in the center frame; editable steps → human saveTest
```

## What already exists (reuse)
- Studio three-pane shell + reserved browser frame (`apps/web/app/studio/page.js`).
- `TestEngine`/registry SDK; the result envelope (`artifacts[]`/`steps[]`); K8s provider + job builder
  + NetworkPolicy builder (all need the D1/D2/D4 edits).
- `authorizedTarget` precedent (`engines.js:17`) — but NOT its redirect-manual SSRF defense (a
  browser must follow redirects; the netpol is the only control).
- `validateTestDefinition` (extend, don't replace).

## NOT in scope (deferred)
- Full-res screenshots + the real worker→artifact channel (D2 ships a thumbnail via stdout).
- Live-stream viewport, record-from-actions, visual/a11y, login/authenticated flows (redaction).
- `LOCAL_DOCKER` for BROWSER (excluded — no per-run egress enforcement).

## Failure modes (per new codepath)

| Codepath | Failure | Test? | Handling | User sees |
| --- | --- | --- | --- | --- |
| Egress denylist on resolved IP | target resolves to `169.254.169.254`/RFC1918/IPv6-ULA | **CRITICAL** | dispatch-time reject → run FAILED with reason | "target resolves to a disallowed address" |
| Sentinel-frame parse | Chromium stderr noise / no frame emitted | required | missing frame → FAILED (not silent pass) | run failed, not a fake pass |
| Editable-steps save | agent principal / invalid browser step | **CRITICAL** | `saveTest` rejects `kind:service`; validator rejects bad steps | rejected with reason |
| Chromium OOM | 64Mi shm / 512Mi mem | required | resource profile (`--disable-dev-shm-usage`, ~1Gi) | run succeeds instead of "Target closed" |
| Per-run pod cold start | image pull stall | required | pre-pull DaemonSet + "starting browser" UI | ~1-2s, reads as intentional |

**Critical gaps flagged:** the egress-denylist-on-resolved-IP test and the editable-steps-invariant
test are non-negotiable security boundaries — mandatory in the plan.

## Test plan (coverage 0/N — new)
- **[CRITICAL] Egress denylist on the resolved IP:** a target host resolving to link-local/RFC1918/
  loopback/metadata/CGNAT/IPv6-ULA is REJECTED at dispatch. The SSRF boundary.
- **[CRITICAL] Editable-steps invariant:** an agent/service principal cannot save; a human edit
  validates + saves; a browser step in a FUNCTIONAL test is rejected at authoring.
- **Engine `execute()` vs real headless Chromium + fixture page:** navigate/click/type/waitForVisible
  + element_visible/text/url assertions produce correct outcomes.
- **Sentinel-frame extraction:** result parsed correctly amid injected Chromium-style stderr; a
  missing frame → FAILED, never a silent pass.
- **Migration:** BROWSER enum applies; pool seeded; capability match routes a BROWSER run to the
  browser pool.
- **[E2E]** Studio: start a browser run → thumbnail appears; edit a step → save → re-run.

## Parallelization
- **Lane A (foundation, first):** migration + enum/capability wiring + browser `ExecutionPool` seed.
- **Lane B (after A):** the `browser-ui` engine + browser-worker image + entrypoint (engine tests).
- **Lane C (after A):** the sandbox floor — `validateEgressPolicy` denylist (IPv4+IPv6) + resolve-at-
  dispatch `/32` + attempt-level audit + `buildKubernetesJob` command param. **Security-critical;
  own review.**
- **Lane D (parallel):** editable-steps write-path + browser-step render + validator extension.
- **Lane E (after B/C):** Studio wiring (screenshot-after via sentinel frame) + the E2E.
- Conflict: B and C both touch `execution-providers.js`/`execution.js` — coordinate.

## Implementation Tasks
- [ ] **T1 (P1, human ~1d / CC ~1h)** — migration — BROWSER `ExecutionType` + 3 enum sites + pool seed + capability whitelist. Verify: a BROWSER run routes to the browser pool.
- [ ] **T2 (P1, human ~1w / CC ~2h)** — engine — `browser-ui` Playwright engine (navigate/click/type/waitForVisible + element assertions) + browser-step schema extension (scoped). Verify: real-Chromium fixture tests.
- [ ] **T3 (P1, human ~1w / CC ~2h)** — worker — browser-worker image + entrypoint (resolve engine, run one, exit, emit sentinel frame) + `buildKubernetesJob` command param + Chromium resource profile. Verify: pod runs one test, exits, frame parsed.
- [ ] **T4 (P1, human ~1w / CC ~2h)** — security — `validateEgressPolicy` denylist (IPv4+IPv6) + resolve-at-dispatch `/32` + attempt-level audit record. Verify: **[CRITICAL]** resolved-to-metadata target rejected.
- [ ] **T5 (P1, human ~4d / CC ~1.5h)** — write-path — editable-steps save via human `saveTest` + validator extension + browser-step renderer. Verify: **[CRITICAL]** agent principal rejected; human edit validates.
- [ ] **T6 (P1, human ~3d / CC ~1h)** — studio — screenshot-after (sentinel-frame thumbnail) into the center pane + `persistDomainResult` BROWSER branch. Verify: E2E browser run visible.
- [ ] **T7 (P2, human ~2d / CC ~30min)** — ops — Chromium image pre-pull DaemonSet + "starting browser" UI state.

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 1 | issues_found | C-then-A wedge; 6/10→folded |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 1 | clean | 6 decisions, scope reduced, 2 critical-gap tests |
| Outside Voice | Claude subagent | Independent 2nd opinion | 1 | issues_found | 5 raised, all code-verified; verdict "not shippable as written" → 3 material reworks folded |

**CROSS-MODEL:** The outside voice materially reshaped Phase A, each finding verified in code: the
per-run job hardcodes `cli.js` so the provider (not just a new image) must change (D1); the sealed
pod has no exit but stdout so the screenshot rides a **sentinel-framed thumbnail** and the "last
line" parse is itself the bug (D2); the `/32` denylist must hit the **resolved IP** + cover **IPv6**
and can't mutate the immutable snapshot (D4); Chromium is forced to `--no-sandbox` and OOMs on the
64Mi shm (D6); and the migration cascade + step-type scoping are wider than the validator.

**VERDICT:** ENG CLEARED (scope reduced, corrections folded) — ready to implement Phase A, Lane A
(migration) first. CEO review already CLEARED. Design review N/A (Studio shell exists; this is
capability + minimal wiring).

NO UNRESOLVED DECISIONS
