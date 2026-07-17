import { nanoid } from "nanoid";
import { ValidationError } from "./errors.js";

// Agentic Phase 1 orchestrator — the durable state machine.
//
//   PLANNING ──▶ GENERATING ──▶ DISPATCHED ──▶ ANALYZING ──▶ DONE
//      │             │              │              │
//      └─────────────┴──────────────┴──────────────┴────────▶ FAILED
//
// The controller advances one AgentRun one step per tick (see AgentRunProcessor.tick).
// It never blocks: a step either advances the run, re-parks it (work not ready yet),
// or fails it. Crash mid-step is safe — the CAS lease is released/reaped and the run
// resumes from its persisted status. Heal is intentionally NOT a state in Phase 1.
//
// This module is deliberately handler-driven: each state has a step handler that does
// the real work (plan, generate, dispatch, analyze). Phase 1 T1 ships the skeleton with
// default no-op handlers that just advance; T3/T4 inject the real ones. That keeps the
// state-machine mechanics testable in isolation from the LLM/dispatch integration.

export const AGENT_RUN_STATES = new Set(["PLANNING", "GENERATING", "DISPATCHED", "ANALYZING", "DONE", "FAILED"]);

export const TERMINAL_STATES = new Set(["DONE", "FAILED"]);

// The happy-path successor for each advanceable state. FAILED is reachable from any
// non-terminal state via failRun(), not through this map.
const SUCCESS_NEXT = {
  PLANNING: "GENERATING",
  GENERATING: "DISPATCHED",
  DISPATCHED: "ANALYZING",
  ANALYZING: "DONE",
};

// Explicit edge set, so an invalid transition is a thrown error, not a silent write.
const TRANSITIONS = {
  PLANNING: ["GENERATING", "FAILED"],
  GENERATING: ["DISPATCHED", "FAILED"],
  DISPATCHED: ["ANALYZING", "FAILED"],
  ANALYZING: ["DONE", "FAILED"],
  DONE: [],
  FAILED: [],
};

export function assertAgentRunTransition(from, to) {
  if (!AGENT_RUN_STATES.has(to) || !(TRANSITIONS[from] || []).includes(to)) {
    throw new ValidationError(`Invalid AgentRun transition ${from} -> ${to}`);
  }
}

export const isTerminal = (status) => TERMINAL_STATES.has(status);

// A lease older than this is treated as a crashed controller and is reclaimable, so a
// crash mid-step never strands a run.
export const DEFAULT_LEASE_MS = 60000;

// A run that has not reached a terminal state within this window is force-failed. Guards the
// one thing the lease can't: a run parked legitimately (DISPATCHED) whose dispatched test
// runs never terminate — a dead worker, a run wedged in RETRYING. Without this, the AgentRun
// parks forever. testRuns have their own timeouts, so this is a backstop, deliberately long.
export const DEFAULT_MAX_RUN_MS = 3600000; // 1 hour

export class AgentRunProcessor {
  // handlers: { PLANNING, GENERATING, DISPATCHED, ANALYZING } — each async (run) => { ready: boolean }.
  //   ready:true  → advance to the success-next state.
  //   ready:false → re-park at the same state (e.g. DISPATCHED waiting on runs to finish).
  //   throw       → the run is failed with the error message.
  // Default handlers advance immediately, so the skeleton walks the whole machine.
  constructor(client, { handlers = {}, leaseMs = DEFAULT_LEASE_MS, maxRunMs = DEFAULT_MAX_RUN_MS, controllerId = `ctl-${nanoid(6)}`, now = () => new Date() } = {}) {
    this.client = client;
    this.leaseMs = leaseMs;
    this.maxRunMs = maxRunMs;
    this.controllerId = controllerId;
    this.now = now;
    this.handlers = { PLANNING: async () => ({ ready: true }), GENERATING: async () => ({ ready: true }), DISPATCHED: async () => ({ ready: true }), ANALYZING: async () => ({ ready: true }), ...handlers };
  }

  _claimable(now) {
    const staleBefore = new Date(now.getTime() - this.leaseMs);
    return {
      status: { in: ["PLANNING", "GENERATING", "DISPATCHED", "ANALYZING"] },
      OR: [{ lockedAt: null }, { lockedAt: { lt: staleBefore } }],
    };
  }

  // CAS-claim the lease: mirror reconcile()'s updateMany-with-unchanged-guard so with N
  // controllers exactly one wins. The guard includes the same lockedAt we read, so a
  // concurrent claim (or a fresh lease) makes this match zero rows.
  async _claim(candidate, now) {
    const claimed = await this.client.agentRun.updateMany({
      where: { id: candidate.id, status: candidate.status, lockedAt: candidate.lockedAt },
      data: { lockedAt: now, lockedBy: this.controllerId },
    });
    return claimed.count > 0;
  }

  // Claim one advanceable run and take at most one step. Returns true if a run was
  // claimable (whether it advanced, re-parked, or failed), false if none was.
  // Single-step helper — do NOT drive with `while (await tick()) {}`: a parked run stays
  // claimable, so that would spin. The controller uses sweep() instead.
  async tick() {
    const now = this.now();
    const candidate = await this.client.agentRun.findFirst({ where: this._claimable(now), orderBy: { createdAt: "asc" } });
    if (!candidate) return false;
    if (await this._claim(candidate, now)) await this.advanceClaimed(candidate);
    return true;
  }

  // Advance every currently-claimable run by AT MOST one step, then return the count
  // touched. This is what the controller loop calls each tick. Bounded (take: limit) and
  // one-step-per-run, so it never spins on a parked run and never starves younger runs —
  // a parked run simply re-parks this pass and is retried next loop iteration.
  async sweep(limit = 50) {
    const now = this.now();
    const candidates = await this.client.agentRun.findMany({ where: this._claimable(now), orderBy: { createdAt: "asc" }, take: limit });
    let touched = 0;
    for (const candidate of candidates) {
      if (await this._claim(candidate, now)) { await this.advanceClaimed(candidate); touched += 1; }
    }
    return touched;
  }

  async advanceClaimed(run) {
    const handler = this.handlers[run.status];
    let result;
    try {
      result = await handler(run);
    } catch (error) {
      await this.failRun(run.id, run.status, String(error?.message || error).slice(0, 1000));
      return;
    }
    if (!result?.ready) {
      // Step not ready (e.g. dispatched runs still executing): release the lease, keep the state.
      await this.client.agentRun.updateMany({ where: { id: run.id, status: run.status }, data: { lockedAt: null, lockedBy: null } });
      return;
    }
    const next = SUCCESS_NEXT[run.status];
    assertAgentRunTransition(run.status, next);
    const now = this.now();
    await this.client.agentRun.updateMany({
      where: { id: run.id, status: run.status },
      data: { status: next, lockedAt: null, lockedBy: null, ...(isTerminal(next) ? { completedAt: now } : {}) },
    });
  }

  // Force-fail any non-terminal run older than maxRunMs. Called once per controller loop
  // (like reconcile). A run whose dispatched tests never terminate parks forever otherwise.
  async reap(maxRunMs = this.maxRunMs) {
    const deadline = new Date(this.now().getTime() - maxRunMs);
    const stuck = await this.client.agentRun.findMany({
      where: { status: { in: ["PLANNING", "GENERATING", "DISPATCHED", "ANALYZING"] }, createdAt: { lt: deadline } },
      orderBy: { createdAt: "asc" },
      take: 50,
    });
    for (const run of stuck) await this.failRun(run.id, run.status, `AgentRun exceeded max duration (${maxRunMs}ms) while ${run.status}`);
    return stuck.length;
  }

  async failRun(id, fromStatus, error) {
    assertAgentRunTransition(fromStatus, "FAILED");
    await this.client.agentRun.updateMany({
      where: { id, status: fromStatus },
      data: { status: "FAILED", error, lockedAt: null, lockedBy: null, completedAt: this.now() },
    });
  }
}
