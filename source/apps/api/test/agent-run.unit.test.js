import test from "node:test";
import assert from "node:assert/strict";
import { AgentRunProcessor, assertAgentRunTransition, AGENT_RUN_STATES, isTerminal } from "../src/agent-run.js";

// In-memory stand-in for prisma.agentRun — just enough of findFirst/updateMany to
// exercise the state machine's CAS mechanics without a database.
//
//   store: [ { id, status, lockedAt, lockedBy, ... } ]
function fakeClient(rows = []) {
  const store = rows.map((r) => ({ lockedAt: null, lockedBy: null, error: null, completedAt: null, createdAt: new Date(0), ...r }));
  const matchesLock = (row, where) => {
    if (!where.OR) return true;
    return where.OR.some((clause) => {
      if ("lockedAt" in clause && clause.lockedAt === null) return row.lockedAt === null;
      if (clause.lockedAt?.lt) return row.lockedAt !== null && row.lockedAt < clause.lockedAt.lt;
      return false;
    });
  };
  const matches = (row, where) => {
    if (where.id !== undefined && row.id !== where.id) return false;
    if (where.status !== undefined) {
      if (where.status.in && !where.status.in.includes(row.status)) return false;
      if (typeof where.status === "string" && row.status !== where.status) return false;
    }
    // lockedAt as a direct equality guard (used by the CAS claim: lockedAt: <value read>)
    if ("lockedAt" in where && !where.OR) {
      const w = where.lockedAt;
      if (w === null && row.lockedAt !== null) return false;
      if (w instanceof Date && !(row.lockedAt instanceof Date && row.lockedAt.getTime() === w.getTime())) return false;
    }
    if (!matchesLock(row, where)) return false;
    return true;
  };
  return {
    _store: store,
    agentRun: {
      async findFirst({ where, orderBy }) {
        let hits = store.filter((r) => matches(r, where));
        if (orderBy?.createdAt === "asc") hits = hits.sort((a, b) => a.createdAt - b.createdAt);
        return hits[0] ? { ...hits[0] } : null;
      },
      async updateMany({ where, data }) {
        let count = 0;
        for (const row of store) if (matches(row, where)) { Object.assign(row, data); count += 1; }
        return { count };
      },
    },
  };
}

test("state set and terminal classification are correct", () => {
  for (const s of ["PLANNING", "GENERATING", "DISPATCHED", "ANALYZING", "DONE", "FAILED"]) assert.equal(AGENT_RUN_STATES.has(s), true);
  assert.equal(isTerminal("DONE"), true);
  assert.equal(isTerminal("FAILED"), true);
  assert.equal(isTerminal("PLANNING"), false);
});

test("assertAgentRunTransition allows the happy path and any-state -> FAILED, rejects the rest", () => {
  assert.doesNotThrow(() => assertAgentRunTransition("PLANNING", "GENERATING"));
  assert.doesNotThrow(() => assertAgentRunTransition("ANALYZING", "DONE"));
  assert.doesNotThrow(() => assertAgentRunTransition("DISPATCHED", "FAILED"));
  assert.throws(() => assertAgentRunTransition("PLANNING", "DISPATCHED")); // no skipping
  assert.throws(() => assertAgentRunTransition("DONE", "ANALYZING")); // terminal is terminal
  assert.throws(() => assertAgentRunTransition("PLANNING", "BOGUS"));
});

test("default handlers walk a run all the way to DONE, one step per tick", async () => {
  const client = fakeClient([{ id: "r1", status: "PLANNING" }]);
  const proc = new AgentRunProcessor(client);
  const seen = [];
  for (let i = 0; i < 4; i += 1) { await proc.tick(); seen.push(client._store[0].status); }
  assert.deepEqual(seen, ["GENERATING", "DISPATCHED", "ANALYZING", "DONE"]);
  assert.equal(client._store[0].lockedAt, null); // lease released
  assert.ok(client._store[0].completedAt); // stamped on terminal
  assert.equal(await proc.tick(), false); // terminal run is no longer claimable
});

test("a not-ready handler re-parks the run at the same state and releases the lease", async () => {
  const client = fakeClient([{ id: "r1", status: "DISPATCHED" }]);
  let ready = false;
  const proc = new AgentRunProcessor(client, { handlers: { DISPATCHED: async () => ({ ready }) } });
  await proc.tick();
  assert.equal(client._store[0].status, "DISPATCHED"); // stayed parked
  assert.equal(client._store[0].lockedAt, null); // lease released so it can retry
  ready = true; // the dispatched runs finished
  await proc.tick();
  assert.equal(client._store[0].status, "ANALYZING"); // now it advances
});

test("a throwing handler fails the run with the error message", async () => {
  const client = fakeClient([{ id: "r1", status: "GENERATING" }]);
  const proc = new AgentRunProcessor(client, { handlers: { GENERATING: async () => { throw new Error("generation blew up"); } } });
  await proc.tick();
  assert.equal(client._store[0].status, "FAILED");
  assert.match(client._store[0].error, /generation blew up/);
  assert.ok(client._store[0].completedAt);
});

test("CAS: with two controllers on one shared store, exactly one advances the run", async () => {
  const client = fakeClient([{ id: "r1", status: "PLANNING" }]);
  // Two processors sharing the same store. Simulate the race: A claims and advances;
  // B, ticking against the now-locked/advanced row, must not double-advance.
  const now = new Date("2026-07-17T00:00:00Z");
  const a = new AgentRunProcessor(client, { controllerId: "A", now: () => now });
  await a.tick(); // A advances PLANNING -> GENERATING and releases
  assert.equal(client._store[0].status, "GENERATING");
  // Now hand-lock the row as if controller B holds a fresh lease mid-step: B's own second
  // controller must see it as unclaimable.
  client._store[0].lockedAt = now;
  client._store[0].lockedBy = "B";
  const c = new AgentRunProcessor(client, { controllerId: "C", now: () => now });
  assert.equal(await c.tick(), false); // fresh lease held by B -> nothing claimable
  assert.equal(client._store[0].status, "GENERATING"); // not double-advanced
});

test("crash-resume: a run with a stale lease is reclaimed and advances", async () => {
  const now = new Date("2026-07-17T01:00:00Z");
  const stale = new Date(now.getTime() - 120000); // 2 min old, past the 60s lease
  const client = fakeClient([{ id: "r1", status: "DISPATCHED", lockedAt: stale, lockedBy: "dead-controller" }]);
  const proc = new AgentRunProcessor(client, { controllerId: "fresh", now: () => now });
  const worked = await proc.tick();
  assert.equal(worked, true);
  assert.equal(client._store[0].status, "ANALYZING"); // resumed past the crashed controller's lease
  assert.equal(client._store[0].lockedBy, null);
});
