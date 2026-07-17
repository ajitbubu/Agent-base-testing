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

export class AgentRunProcessor {
  // handlers: { PLANNING, GENERATING, DISPATCHED, ANALYZING } — each async (run) => { ready: boolean }.
  //   ready:true  → advance to the success-next state.
  //   ready:false → re-park at the same state (e.g. DISPATCHED waiting on runs to finish).
  //   throw       → the run is failed with the error message.
  // Default handlers advance immediately, so the skeleton walks the whole machine.
  constructor(client, { handlers = {}, leaseMs = DEFAULT_LEASE_MS, controllerId = `ctl-${nanoid(6)}`, now = () => new Date() } = {}) {
    this.client = client;
    this.leaseMs = leaseMs;
    this.controllerId = controllerId;
    this.now = now;
    this.handlers = { PLANNING: async () => ({ ready: true }), GENERATING: async () => ({ ready: true }), DISPATCHED: async () => ({ ready: true }), ANALYZING: async () => ({ ready: true }), ...handlers };
  }

  // Claim one advanceable run and take at most one step. Returns true if it did work
  // (so the controller can drain with `while (await tick()) {}`), false if none was claimable.
  async tick() {
    const now = this.now();
    const staleBefore = new Date(now.getTime() - this.leaseMs);
    const candidate = await this.client.agentRun.findFirst({
      where: {
        status: { in: ["PLANNING", "GENERATING", "DISPATCHED", "ANALYZING"] },
        OR: [{ lockedAt: null }, { lockedAt: { lt: staleBefore } }],
      },
      orderBy: { createdAt: "asc" },
    });
    if (!candidate) return false;

    // CAS-claim the lease: mirror reconcile()'s updateMany-with-unchanged-guard so with N
    // controllers exactly one wins. The guard includes the same lockedAt we read, so a
    // concurrent claim (or a fresh lease) makes this match zero rows.
    const claimed = await this.client.agentRun.updateMany({
      where: { id: candidate.id, status: candidate.status, lockedAt: candidate.lockedAt },
      data: { lockedAt: now, lockedBy: this.controllerId },
    });
    if (!claimed.count) return true; // lost the race; another controller has it, try again next tick

    await this.advanceClaimed(candidate);
    return true;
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

  async failRun(id, fromStatus, error) {
    assertAgentRunTransition(fromStatus, "FAILED");
    await this.client.agentRun.updateMany({
      where: { id, status: fromStatus },
      data: { status: "FAILED", error, lockedAt: null, lockedBy: null, completedAt: this.now() },
    });
  }
}
