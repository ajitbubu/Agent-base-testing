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
    if (where.createdAt?.lt && !(row.createdAt < where.createdAt.lt)) return false;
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
      async findMany({ where, orderBy, take }) {
        let hits = store.filter((r) => matches(r, where));
        if (orderBy?.createdAt === "asc") hits = hits.sort((a, b) => a.createdAt - b.createdAt);
        if (take) hits = hits.slice(0, take);
        return hits.map((r) => ({ ...r }));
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

test("sweep advances every claimable run by exactly one step per call", async () => {
  const client = fakeClient([
    { id: "a", status: "PLANNING", createdAt: new Date(1) },
    { id: "b", status: "GENERATING", createdAt: new Date(2) },
    { id: "c", status: "DONE", createdAt: new Date(3) }, // terminal — not claimable
  ]);
  const proc = new AgentRunProcessor(client);
  const touched = await proc.sweep();
  assert.equal(touched, 2); // a and b, not the terminal c
  assert.equal(client._store.find((r) => r.id === "a").status, "GENERATING");
  assert.equal(client._store.find((r) => r.id === "b").status, "DISPATCHED");
  assert.equal(client._store.find((r) => r.id === "c").status, "DONE");
});

test("sweep does NOT let an older parked run starve a younger ready run", async () => {
  // The classic drain bug: oldest run is parked (DISPATCHED not ready). A while(tick())
  // drain would stop there forever; sweep advances the younger run in the same pass.
  const client = fakeClient([
    { id: "old", status: "DISPATCHED", createdAt: new Date(1) },
    { id: "young", status: "PLANNING", createdAt: new Date(2) },
  ]);
  const proc = new AgentRunProcessor(client, { handlers: { DISPATCHED: async () => ({ ready: false }) } });
  await proc.sweep();
  assert.equal(client._store.find((r) => r.id === "old").status, "DISPATCHED"); // re-parked, not advanced
  assert.equal(client._store.find((r) => r.id === "young").status, "GENERATING"); // still advanced
});

test("reap force-fails a non-terminal run past the max duration, leaves fresh + terminal runs alone", async () => {
  const now = new Date("2026-07-17T05:00:00Z");
  const old = new Date(now.getTime() - 2 * 3600000); // 2h old, past the 1h max
  const fresh = new Date(now.getTime() - 60000); // 1 min old
  const client = fakeClient([
    { id: "stuck", status: "DISPATCHED", createdAt: old },
    { id: "young", status: "DISPATCHED", createdAt: fresh },
    { id: "done", status: "DONE", createdAt: old }, // terminal — never reaped even if old
  ]);
  const proc = new AgentRunProcessor(client, { now: () => now });
  const reaped = await proc.reap();
  assert.equal(reaped, 1);
  const byId = (id) => client._store.find((r) => r.id === id);
  assert.equal(byId("stuck").status, "FAILED");
  assert.match(byId("stuck").error, /exceeded max duration/);
  assert.ok(byId("stuck").completedAt);
  assert.equal(byId("young").status, "DISPATCHED"); // too fresh — left alone
  assert.equal(byId("done").status, "DONE"); // terminal — untouched
});

test("N-safe: two controllers racing on the SAME snapshot, exactly one claims and advances", async () => {
  const client = fakeClient([{ id: "r1", status: "PLANNING", createdAt: new Date(1) }]);
  const now = new Date("2026-07-17T02:00:00Z");
  const a = new AgentRunProcessor(client, { controllerId: "A", now: () => now });
  const b = new AgentRunProcessor(client, { controllerId: "B", now: () => now });
  // Both controllers read the same claimable snapshot (the race window), then both attempt
  // the CAS claim on it. The lockedAt guard means exactly one wins.
  const snapshot = { ...client._store[0] };
  const aWon = await a._claim(snapshot, now);
  const bWon = await b._claim(snapshot, now);
  assert.equal(aWon, true);
  assert.equal(bWon, false); // b's guard (lockedAt: null) no longer matches — a holds the lease
  assert.equal(client._store[0].lockedBy, "A");
  // The winner advances exactly once; the loser is a no-op.
  await a.advanceClaimed(snapshot);
  assert.equal(client._store[0].status, "GENERATING");
});
