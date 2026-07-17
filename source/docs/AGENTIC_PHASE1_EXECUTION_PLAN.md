# Agentic Testing — Phase 1 Execution Plan

Locked by `/plan-eng-review` on 2026-07-17. Source of truth for the strategic framing:
the CEO plan (`~/.gstack/projects/source/ceo-plans/2026-07-17-agentic-testing-layer.md`).
This document is the engineering execution plan: what Phase 1 builds, how, and what it does not.

**Status:** proposed, reviewed. Nothing built yet.

## What Phase 1 is (after scope reduction)

One **orchestrator agent** that autonomously drives the test types the platform already
executes, under the existing governance spine. It does NOT build browser/visual/a11y (Phase 2),
NOT the scheduler (Phase 1.5), NOT full identity plumbing (Phase 1.6), and — after review —
NOT self-healing (deferred until field-level schema diffing exists).

Phase 1 loop: **plan → generate → dispatch → analyze.** Triggers: manual + CI only.

## Locked decisions (from the review)

| # | Decision | Why |
| --- | --- | --- |
| D1 | Orchestrator-only Phase 1. Scheduler → 1.5, full identity → 1.6, **heal cut** to a later phase. | Prove the risky core before automating cadence; heal depends on a capability that doesn't exist (see D-heal). |
| D2 | Orchestrator = a **durable state machine** (`AgentRun` row), advanced one step per controller tick via CAS-claim, never blocking. Mirrors the `testRun`/`ExecutionJob` durable pattern. | Dispatched runs complete out-of-band; a blocking loop would stall the shared control loop and die on restart. |
| D3 | LLM steps (plan, analyze) are **offloaded to the existing job queue** (aiGenerationJob-style); the state machine parks on them like it parks on test runs. No LLM call runs inline in the controller tick. | `analyzeRun` makes 2 LLM calls per failed run; inline in the single-threaded loop (30s readiness stale-gate) it stalls dispatch cluster-wide and can flip the controller to 503. |
| D4 | Write invariant at the **write boundary**: the agent principal may only create `PENDING_REVIEW` candidates; it is **denied direct test-write** (`saveTest` / `TEST_WRITE`). Tested there. `publish()` stays human-only too. | `publish()` writes via `repository.saveTest()` ([ai-generation.js:40](../apps/api/src/ai-generation.js#L40)); the agent never calls `publish()`. The real primitive to lock is `saveTest`, not `publish()`. |
| D5 | **Dedicated agent ServiceAccount** in Phase 1 (not shared with CI). Attribution + independent revoke work day one. Full per-agent role scoping → 1.6. | A shared SA makes agent actions indistinguishable from CI in the audit trail and "revoke = disable" kills CI too — undercutting the compliance moat that is the whole point. |
| D6 | Planner quality gate = a **new selection/coverage eval** (extend the AI evaluation subsystem): seed a known API + expected must-test set, score the planner's picks. Phase 1 exit criterion. | The existing eval grades generated-test *validity*, not *selection*. A planner that confidently tests the wrong things ships signed, useless reports. |
| D7 | Dispatched `testRun`s carry an **`agentRunId` back-reference**; the tick does ONE aggregate count per session ("non-terminal runs where agentRunId = X"), advancing when zero. Same mechanism for parked LLM jobs. | Naive per-run polling every tick scales as sessions×runs×tick-rate — a query storm. Batched count is flat. |
| D-heal | **Self-healing CUT from Phase 1.** The planned reuse of `ai-intelligence` schema-diff is operation-level only ([ai-intelligence.js:5](../apps/api/src/ai-intelligence.js#L5)) — blind to field-level drift (renamed/retyped/removed fields), which is what actually breaks tests. Heal returns in a later phase that first builds field-level diffing. | A heal that fires only on whole-endpoint add/remove looks present but almost never works — worse than absent. Code-verified. |

## State machine (revised)

```text
  ┌──────────┐  enqueue plan job (LLM, offloaded)   ┌──────────────┐
  │ PLANNING │ ───────────────────────────────────▶ │  (parked)    │
  └──────────┘                                       └──────┬───────┘
                                                     plan job done
                                                            ▼
  ┌────────────┐  enqueue generation jobs (LLM)      ┌──────────────┐
  │ GENERATING │ ──────────────────────────────────▶ │  (parked)    │
  └────────────┘                                      └──────┬───────┘
                                                      gen jobs done
                                                            ▼
  ┌────────────┐  createRun × K (agentRunId set)     ┌──────────────┐
  │ DISPATCHED │ ──────────────────────────────────▶ │  (parked)    │
  └────────────┘  park on: count(non-terminal        └──────┬───────┘
                  runs where agentRunId=X) > 0        all runs terminal
                                                            ▼
  ┌───────────┐  enqueue analyze jobs for failures   ┌──────────────┐
  │ ANALYZING │ ────────────────────────────────────▶│  (parked)    │
  └───────────┘  (classify only — NO heal)           └──────┬───────┘
                                                      analyze done
                                                            ▼
                                                    ┌──────────────┐
                                                    │ DONE / FAILED │
                                                    └──────────────┘

Every step: CAS-claim the AgentRun, do at most one transition, re-park.
Never a blocking wait. Crash mid-session → resumes from the persisted state.
```

## What already exists (reuse, do not rebuild)

| Sub-problem | Existing code | Phase 1 usage |
| --- | --- | --- |
| Durable async work + N-safe loop | `ExecutionController.reconcile` CAS pattern, controller loop ([execution.js](../apps/api/src/execution.js), [controller/server.js](../apps/controller/src/server.js)) | The `AgentRun` state machine mirrors it (D2). |
| LLM job queue + processor | `AiGenerationProcessor.tick` + `aiGenerationJob` ([ai-generation.js](../apps/api/src/ai-generation.js)) | Plan/analyze steps enqueue here (D3). |
| Governed test dispatch | `ExecutionService.createRun` — quota/secrets/pools/region/metering ([execution.js:36](../apps/api/src/execution.js#L36)) | Agent dispatch (with the integration caveat below). |
| Candidate + human review | generation → `PENDING_REVIEW` → review queue ([ai-generation.js](../apps/api/src/ai-generation.js)) | Agent output lands here; never auto-published (D4). |
| Failure classification | `AiIntelligenceService.analyzeRun` (2 LLM calls, FAILED runs) ([ai-intelligence.js:32](../apps/api/src/ai-intelligence.js#L32)) | The analyze step (offloaded per D3). |
| Eval harness | AI evaluation subsystem (`AiEvaluation*`, ADR-024) | Extended with a selection scorer (D6). |
| Service-account identity | `ServiceAccount` + `allowedServiceAccounts` secret gating | A dedicated agent SA (D5). |

## NOT in scope (deferred, with reason)

- **Self-healing** — depends on field-level schema diffing that doesn't exist (D-heal). Later phase.
- **Scheduler / cadence triggers** — Phase 1.5. Manual + CI triggers fully exercise the loop.
- **Full agent-identity plumbing** (per-agent roles, fine-grained scoping) — Phase 1.6. Phase 1 ships a dedicated SA only (D5).
- **Browser / visual / ADA dimensions** — Phase 2, via integration (Playwright-MCP, axe-core, Applitools), not build.
- **Field-level schema diffing** — prerequisite for heal; its own work item.

## Failure modes (per new codepath)

| Codepath | Failure | Test? | Handling? | User sees |
| --- | --- | --- | --- | --- |
| `createRun` dispatch from controller | No `ExecutionService` in the controller process today; must build an authenticated instance per tenant/tick | required | **integration to build** — flagged, not free reuse | n/a (build risk) |
| `createRun` dispatch | 429 `EXECUTION_QUOTA_EXCEEDED` | required | model as **retry**, not `FAILED`; stable idempotency key per (AgentRun, test) | session waits, not errored |
| DISPATCHED parked | a dispatched run never terminates (stuck) | required | per-session timeout / reaper → session `FAILED` with reason | session marked failed, visible |
| Write boundary | agent principal attempts `saveTest` / publish | **CRITICAL** | assertion throws (D4) | n/a — invariant |
| Planner | picks the wrong operations to test | eval (D6) | selection eval gate before trust | signed-but-wrong report if ungated |
| Controller tick | LLM latency inline | required | offloaded to job queue (D3) — never inline | no cluster-wide stall |
| AgentRun | controller crash mid-session | required | resumes from persisted state (D2, durable) | session continues after restart |

**Critical gap:** the write-boundary invariant (D4) — no test AND no handling today because the
feature is new. It is the security boundary; its test is mandatory (below), not optional.

## Test plan

Coverage is 0% (new feature). Mandatory tests:

- **[CRITICAL] Write-boundary invariant** — agent principal attempting `saveTest` (or the
  publish/approve transition) throws; agent output can only reach `PENDING_REVIEW`. This is the
  security boundary.
- **State-machine transitions** — each edge, including partial fan-in (some runs terminal, some
  not → stays parked) and the DISPATCHED→ANALYZING join.
- **Durability** — crash mid-session resumes from persisted state.
- **N-safety** — two controllers, one session: exactly one advances (CAS).
- **Dispatch failure** — `createRun` 429 → retry (not FAILED); stuck run → reaper → FAILED.
- **[→EVAL] Planner selection** — known API + expected must-test set → precision/recall score (D6).
- **Analyze** — classifies FAILED runs (reuses `analyzeRun`); does NOT propose healed tests.

## Parallelization

| Step | Modules | Depends on |
| --- | --- | --- |
| S1 `AgentRun` model + state machine skeleton | `apps/api/prisma`, `apps/api/src` | — |
| S2 controller tick integration (claim/advance) | `apps/controller/src`, `apps/api/src` | S1 |
| S3 authenticated `createRun`-in-controller | `apps/controller/src`, `apps/api/src/execution` | S1 |
| S4 LLM-step offload (plan/analyze jobs) | `apps/api/src/ai-generation`, `ai-intelligence` | S1 |
| S5 write-boundary invariant + dedicated SA | `apps/api/src/ai-generation`, `auth`, `prisma` | — |
| S6 planner selection eval | `apps/api/src` (eval subsystem) | S1 |

- **Lane A (foundation, first):** S1 → then S2/S3/S4 depend on it.
- **Lane B (parallel, independent):** S5 (invariant + SA) touches auth/generation, not the state machine — can proceed alongside S1.
- **Lane C (parallel):** S6 (eval) is independent of the runtime loop.
- After S1 merges: S2, S3, S4 in parallel worktrees. **Conflict flag:** S3 and S4 both touch `apps/api/src/execution`/`ai-generation` — coordinate or serialize.

## Implementation Tasks
Synthesized from this review's findings. Each derives from a locked decision.

- [ ] **T1 (P1, human: ~2d / CC: ~2h)** — model — `AgentRun` model + durable state machine (PLANNING→…→DONE/FAILED), CAS-advance.
  - Surfaced by: Architecture D2. Files: `apps/api/prisma/schema.prisma`, `apps/api/src/agent-run.js`. Verify: state-transition unit tests + crash-resume test.
- [ ] **T2 (P1, human: ~1d / CC: ~1h)** — controller — wire the AgentRun tick into the controller loop (claim/advance/re-park).
  - Surfaced by: D2. Files: `apps/controller/src/server.js`, `apps/api/src`. Verify: N-safety integration test (2 controllers, 1 session).
- [ ] **T3 (P1, human: ~2d / CC: ~2h)** — execution — build an authenticated `ExecutionService` usable from the controller process for the agent SA; dispatch via `createRun` with stable idempotency keys; 429→retry.
  - Surfaced by: Outside voice (feasibility). Files: `apps/controller/src`, `apps/api/src/execution.js`. Verify: dispatch integration test incl. quota-retry.
- [ ] **T4 (P1, human: ~1.5d / CC: ~1.5h)** — ai — offload plan/analyze as queued jobs; state machine parks on them via the batched-count mechanism (D7).
  - Surfaced by: D3, D7. Files: `apps/api/src/ai-generation.js`, `ai-intelligence.js`. Verify: no LLM call inline in the tick; parked-count advance test.
- [ ] **T5 (P1, human: ~1d / CC: ~45min)** — security — write-boundary invariant (deny agent `saveTest`/`TEST_WRITE`; agent output → PENDING_REVIEW only) + dedicated agent ServiceAccount.
  - Surfaced by: D4, D5. Files: `apps/api/src/ai-generation.js`, `auth`, `prisma`, seed. Verify: **[CRITICAL]** agent principal → `saveTest` throws.
- [ ] **T6 (P1, human: ~1.5d / CC: ~1.5h)** — eval — planner selection/coverage eval + labeled must-test fixture; wire as the Phase 1 exit gate.
  - Surfaced by: D6. Files: `apps/api/src` (eval subsystem), fixtures. Verify: eval runs, scores planner picks, gates.
- [ ] **T7 (P2, human: ~0.5d / CC: ~20min)** — reliability — stuck-run reaper (dispatched run never terminal → session FAILED with reason).
  - Surfaced by: Failure modes. Files: `apps/api/src/agent-run.js`. Verify: stuck-run test.

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 1 | issues_found | 5 proposals, 5 accepted; 9/10 after adversarial fix |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 1 | clean | 6 issues, 1 critical gap, scope reduced |
| Outside Voice | Claude subagent | Independent 2nd opinion | 1 | issues_found | 5 raised, all code-verified; 4 changed the plan |

**CROSS-MODEL:** The outside voice materially improved the plan against 4 of 5 locked decisions, each verified in code: heal-diff is operation-level and blind to field drift (heal **cut** from Phase 1); LLM steps inline would stall the shared control loop (**offloaded** to the job queue); the publish assertion guarded a door the agent can't reach (**moved** to the `saveTest` write boundary); a shared ServiceAccount makes agent actions unattributable (**dedicated agent SA** pulled into Phase 1). The scheduler and full identity plumbing stay deferred (1.5 / 1.6).

**VERDICT:** ENG CLEARED (scope reduced) — ready to implement Phase 1. CEO review already CLEARED. Design review not applicable (no UI in Phase 1).

NO UNRESOLVED DECISIONS
