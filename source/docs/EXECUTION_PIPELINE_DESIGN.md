# Durable Execution Pipeline — System Design

Status: proposal. Grounds the redesign in the current code (`apps/api/src/execution.js`,
`apps/api/src/queue.js`, `apps/controller/src/server.js`, `apps/worker/src/server.js`)
and the failure modes observed in local operation.

---

## 1. Requirements

### Functional
- Accept a test-run request and execute it asynchronously against a registered worker or an isolated pool (LOCAL_DOCKER / Kubernetes Job / customer runner).
- Exactly-one **terminal** outcome per run: `PASSED | FAILED | TIMED_OUT | DEAD_LETTERED | CANCELED`.
- At-least-once dispatch with idempotent effects: retries and duplicate deliveries must not double-charge, double-publish evidence, or corrupt state.
- Idempotent submission: same `Idempotency-Key` returns the original run.
- Cancellation wins over a late worker result.
- Progress streaming (SSE) and durable event log per run.

### Non-functional
- **Durability:** no run is lost if Redis is flushed, the controller crashes, or a worker dies mid-flight. PostgreSQL is the source of truth; Redis is a fast-path hint.
- **Latency:** enqueue→dispatch p50 < 1s on the happy path; recovery path (reconcile) bounded to a few seconds.
- **Availability:** control plane survives one worker misbehaving and one controller restart with no stuck runs.
- **Isolation:** one tenant's load cannot starve another indefinitely.
- **Observability:** every run's lifecycle is reconstructable from the DB event log + traces.

### Constraints
- Existing stack: Node 20+, Express, Prisma/PostgreSQL, Redis, OpenTelemetry. Keep it.
- Small team; prefer boring, debuggable mechanisms over a broker (Kafka/Temporal) until scale demands it.
- Workers must run untrusted test code in isolation (network policy, non-root, read-only rootfs) — already handled by the provider layer.

---

## 2. Current Architecture

```
POST /api/tests/:id/run
      │  (Express, api :4000)
      ▼
 ExecutionService.createRun ──tx──► Postgres: TestRun(QUEUED) + ExecutionSnapshot
                                                + ExecutionJob(READY) + Event
      │ best-effort (catch swallow)
      ▼
   Redis LIST  aqp:execution:ready   +   SET  :members   (SADD-dedup, LPUSH)
      ▲                                     ▲
      │ reconcile() re-enqueues READY       │ single shared connection
      │                                     │
 ExecutionController loop (controller :4200)
   while(!stopping){ reconcile(); while(tick()){} while(aiTick()){} sleep(1s) }
      │ tick(): brPop → load job → pick ONLINE worker by capability
      │         → CAS lease (updateMany READY→LEASED, attempts++) → dispatch
      ▼
   POST worker.endpoint/execute  (worker :4100)  OR  provider.execute (docker/k8s pool)
      ▼
   Worker runs engine, returns result JSON → controller writes terminal state
```

**What's already right** (keep it):
- **DB is the source of truth**, Redis is a disposable hint. `createRun` commits the job as `READY` then does `queue.enqueue(jobId).catch(()=>{})` (`execution.js:106`). If Redis is down/flushed, `reconcile()` re-enqueues every `READY` job (`execution.js:146-147`). This is the right durability posture.
- **CAS leasing:** `updateMany({ where: { id, status: READY }, data: { status: LEASED, attempts: +1 } })` and check `claimed.count` (`execution.js:161-162`). Two controllers racing the same job → only one wins the row update. This is the real concurrency guard, independent of the queue.
- **Lease recovery:** expired `LEASED` jobs are retried by `reconcile()` (`execution.js:139-140` region). A worker that dies mid-run doesn't strand the job.
- **Cancellation checks** before RUNNING and before writing terminal state (`dispatch` `execution.js:187,195`).
- **Snapshot immutability:** the run executes a frozen `ExecutionSnapshot`; worker-returned tenant IDs are ignored (`execution.js:209`).

---

## 3. Problems (observed this session) and Deep-Dive Fixes

### P1 — Blocking dequeue starves the recovery loop  *(fixed, keep hardened)*
`tick()` called `dequeue(0)` → `brPop(key, 0)` = **block forever** on an empty list
(`queue.js:17`). Because the controller uses **one Redis connection** for both the
blocking `brPop` and the `eval`/`lLen` of enqueue/depth, once the list drained the loop
wedged: `reconcile()` never ran again, `READY` jobs were never re-enqueued, runs sat in
`QUEUED` forever. Fixed to `dequeue(1)`.

**Target design — separate the blocking path from everything else:**
- Give the controller a **dedicated Redis connection for `brPop`** and a second connection (or the shared pool) for `enqueue`/`lLen`/`sRem`. node-redis: `client.duplicate()`. This removes head-of-line blocking entirely; `/health/ready`'s `queue.depth()` stops contending with the loop's `brPop`.
- Keep the bounded `brPop(1)` regardless, so the loop stays responsive and `reconcile()` runs each iteration even if the notification path is silent.

### P2 — Non-atomic dequeue drifts the dedup set → permanent stuck jobs
`dequeue` does `brPop` then a **separate** `sRem` (`queue.js:17`). If the process dies or
errors between them, the jobId stays in `:members`. Every future `enqueue` for that id is
a no-op (`SADD==1` is false → no `LPUSH`), so `reconcile()` can never put it back on the
list. We saw exactly this: `list=0, members=3`, three runs stuck `QUEUED` forever.

**Target design — make the dedup set self-healing, not a permanent gate:**
- **Option A (preferred): drop the `:members` set entirely.** Its only job is dedup, but the DB already dedups: `tick()` re-checks `status === READY` and the CAS lease makes duplicate list entries harmless (a second delivery finds the job already `LEASED`/`COMPLETED` and no-ops via `claimed.count === 0`). A bare `LPUSH`/`brPop` with idempotent consumers is simpler and cannot drift. Reconcile stops being blocked by a phantom set.
- **Option B (if dedup must stay):** make enqueue+dequeue atomic per side and add a TTL/repair. Move `sRem` into the same atomic step as consumption isn't possible with `brPop` across connections, so instead run a periodic repair: `SMEMBERS :members` minus `LRANGE list` minus `in-flight LEASED` → `SREM` the difference. Belt-and-suspenders; still more moving parts than Option A.

Recommendation: **Option A.** The set adds a failure mode without adding a guarantee the DB doesn't already provide.

### P3 — Single controller, no HA, wedge-prone loop
One `while` loop drives reconcile+tick. If it hangs (P1) or the process dies, nothing
dispatches. `--watch` restarts left it dead with `"The client is closed"` because the loop
kept using the Redis client after `shutdown()` called `queue.close()`.

**Target design:**
- **Clean shutdown ordering:** set `stopping = true`, `await` the in-flight loop iteration to finish (a `loopDonePromise`), *then* `queue.close()` + `prisma.$disconnect()`. Never close the client out from under a running iteration. Guard each `queue` call so a mid-shutdown close surfaces as a clean loop exit, not an error log.
- **Horizontal controllers (N ≥ 2) — IMPLEMENTED:** the CAS lease already makes multiple controllers safe for *dispatch*. The remaining risk was reconcile's *sweeps* double-processing. **Chose CAS-per-item over `pg_try_advisory_lock`:** a session-level advisory lock is a footgun with a connection pool (lock and unlock can land on different pooled connections, leaking the lock and stopping sweeps forever), and CAS lets different controllers reclaim *different* jobs in parallel instead of serializing behind one sweeper. Implementation: expired-lease reclaim now claims each job with a conditional `updateMany({ where: { id, status: LEASED, leaseExpiresAt < now }, data: { leaseExpiresAt: +leaseMs } })` — only one controller's update matches; the canceled-attempt cleanup claims each attempt with `updateMany({ where: { id, completedAt: null }, ... })`. READY re-enqueue (LPOS-idempotent), worker OFFLINE sweep (`updateMany`), and k8s orphan cancels (idempotent) were already concurrency-safe. Proven by the `concurrent controllers reclaim an expired lease exactly once` integration test. No broker, no lock to leak.
- **Liveness:** `/health/ready` must reflect loop liveness, not just Express. Have the loop stamp `lastLoopAt`; readiness fails if the loop hasn't ticked in > 3× interval. Kubernetes then restarts a wedged controller automatically.

### P4 — Worker lifecycle fragility  *(mostly fixed)*
Register-once-and-swallow meant a worker that booted before the controller never registered
(fixed: retry + re-register on heartbeat 404). Heartbeat for an unknown worker crashed the
whole control plane via unhandled P2025 (fixed: return 404, never throw).

**Target design — formalize the worker state machine:**
```
        register (retry/backoff)          heartbeat 404
  boot ───────────────────────► ONLINE ──────────────► (re-register)
                                  │  ▲ heartbeat<TTL
              heartbeat>TTL       │  │
                                  ▼  │
                               OFFLINE (reconcile sweep)
   SIGTERM → DRAINING (stop taking work, finish active, POST /drain) → exit
```
- Registration is **declarative + idempotent** (upsert by stable `WORKER_ID`; today it's a random UUID per boot, which litters the table with dead rows). Give workers a stable identity (hostname/pod name) so restarts reuse their row instead of accumulating `DRAINING/OFFLINE` ghosts.
- Heartbeat carries `activeJobs` and capabilities; controller's `heartbeatTtlMs` sweep marks stale workers `OFFLINE` (already present, `execution.js:148`).
- **Capability + tenant routing:** worker selection is `capabilities has executionType` with no org scope (`execution.js:158`). Fine for shared infra, but add an optional `poolId`/tenant affinity filter so dedicated workers can be pinned, and so tests never dispatch to a foreign-tenant worker in multi-tenant deployments.

### P5 — No fairness / backpressure across tenants
One global FIFO list. A tenant that submits 10k runs monopolizes dispatch order.
`createRun` enforces per-tenant *submission* limits, but not *dispatch* fairness.

**Target design:**
- Per-tenant ready sub-queues + weighted round-robin in `tick()` (pick next tenant fairly, then its oldest READY job). Cheap version: keep the single list but have `tick()` skip-and-requeue when a tenant already has `maxConcurrentDispatch` in-flight, so no tenant exceeds its share. The DB already tracks in-flight per tenant (`LEASED`/`RUNNING` count).
- This is a **grow-into-it** item; single FIFO is fine below ~1 dispatch/sec/tenant.

---

## 4. Data Model (unchanged core, with notes)

```
TestRun         id, org, project, status, executionType, engineId, poolId?,
                idempotencyKey (unique per org), timeoutAt, snapshot, result, timestamps
ExecutionJob    id, runId(1:1), status(READY|LEASED|COMPLETED|CANCELED),
                attempts, maxAttempts, leaseOwnerId, leaseExpiresAt, availableAt, traceContext
ExecutionSnapshot  immutable frozen test definition + config + secretReferences + egress policy
ExecutionAttempt   runId+attemptNumber (unique), workerId|provider, outcome, startedAt, completedAt
ExecutionEvent     append-only lifecycle log (drives SSE + audit)
DeadLetterJob      runId(1:1), reason  — terminal parking for exhausted retries
WorkerInstance     id, endpoint, capabilities[], maxConcurrency, activeJobs, status, lastHeartbeatAt
```
Notes:
- `ExecutionJob.availableAt` already exists for backoff scheduling (`makeReady` sets it); wire it into `tick()` re-enqueue delay so retries respect exponential backoff without busy-looping.
- Add index on `ExecutionJob(status, availableAt)` — the reconcile scan `where status=READY and availableAt<=now` runs every tick.
- Add partial index on `WorkerInstance(status) where status='ONLINE'` for the hot selection query.

---

## 5. Queue Semantics — Target Contract

At-least-once with idempotent consumption. The list is a **hint**, the DB is truth.

| Concern | Mechanism |
|---|---|
| Enqueue | `LPUSH` (no dedup set). Best-effort; failure is fine. |
| Notify/consume | dedicated `brPop(1)` connection |
| Recovery | `reconcile()` re-`LPUSH`es every `READY, availableAt<=now` job each tick |
| De-dup / exactly-one dispatch | CAS lease `updateMany READY→LEASED` + `claimed.count` check |
| Lost dequeue (crash after brPop) | job still `READY` in DB → next reconcile re-enqueues. No drift, because no set to drift. |
| Backoff | `availableAt = now + base·2^attempt`; reconcile filters on it |
| Dead-letter | `attempts >= maxAttempts` → `DeadLetterJob` + `TestRun.DEAD_LETTERED` |

The single most important property: **any job that is `READY` in Postgres is guaranteed to be
re-enqueued by reconcile within one tick, regardless of Redis state.** P1/P2 both violated
this; the target restores it unconditionally.

---

## 6. Scale & Reliability

**Load estimate (design point):** 50 tenants, 20 runs/min peak each = ~17 runs/sec.
Each run: 1 insert-tx, 1 LPUSH, 1 brPop, 1 lease-tx, 1 HTTP dispatch, 1 terminal-tx.
Postgres does ~4 small tx/run → ~70 tx/sec: trivial for one primary. Redis ops negligible.
The bottleneck is **worker execution concurrency**, not the control plane.

- **Scale workers horizontally:** they self-register; `maxConcurrency` × worker count = throughput. Controller is not on the data path of test execution.
- **Scale controllers to 2–3** for HA (§P3), not throughput. They coordinate via CAS + advisory-locked sweeps.
- **Postgres:** single primary handles this comfortably; add a read replica only when the SSE/event reads dominate. The hot write path is small transactions.
- **Failover:** controller crash → K8s restart (readiness reflects loop liveness) → reconcile re-enqueues everything `READY` and reclaims expired leases. Worker crash → lease expiry → retry on another worker. Redis loss → reconcile rebuilds the list from Postgres; zero run loss.
- **Monitoring/alerting** (extend the existing `/metrics`): `aqp_pending_jobs` (READY depth), `aqp_queue_depth` (Redis vs DB divergence — a drift alarm), oldest-READY age (dispatch latency SLI), lease-expiry rate (worker health), dead-letter rate, controller `lastLoopAt` staleness.

---

## 7. Trade-off Analysis

| Decision | Chosen | Alternative | Why |
|---|---|---|---|
| Broker | Postgres + Redis-as-hint | Kafka / Temporal / SQS | Team size + debuggability. DB-truth gives durability without a broker. Revisit at >100 runs/sec or cross-region. |
| Dedup | Drop `:members`, rely on CAS lease | Keep set + repair job | Set adds a drift failure mode without adding a guarantee. Fewer moving parts wins. |
| Concurrency safety | CAS lease on a DB row | Distributed lock / single consumer | Lease is already there, works across N controllers, survives restarts. |
| HA | N controllers + advisory-locked sweeps | Leader election (etcd/Raft) | Advisory lock is one line of SQL; Raft is a dependency we don't need yet. |
| Blocking dequeue | dedicated brPop connection + bounded timeout | fully poll-based (no brPop) | brPop gives sub-100ms fast path; dedicated connection removes the HoL cost. Poll-only adds latency. |
| Fairness | single FIFO now, per-tenant later | per-tenant queues now | Premature below ~1 dispatch/sec/tenant. Build when a tenant actually starves others. |
| Worker identity | stable ID (host/pod) | random UUID per boot (today) | Stable ID stops ghost-row accumulation and makes restarts reuse state. |

---

## 8. What I'd Revisit As It Grows

1. **>100 runs/sec or strict ordering per tenant** → move the hint layer to Redis Streams (consumer groups give built-in at-least-once + per-consumer ack) or adopt Temporal for the orchestration and keep Postgres for evidence.
2. **Multi-region execution** → the queue and controller become regional; the lease/`availableAt` model still holds, but reconcile must be region-scoped and workers region-pinned (the `executionRegion` field is already on the run).
3. **Long-running / streaming executions** → the request/response `POST /execute` with `AbortSignal.timeout` model caps at the HTTP timeout; switch to a job-poll or bidirectional stream for multi-minute runs.
4. **Exactly-once side effects** (billing, evidence) — **double-emit CLOSED.** The terminal transition is now CAS-claimed (`updateMany({ where: { id, status: { notIn: TERMINAL } }, ... })`); a racing attempt (retry overlap or a second controller) sees count 0 and returns before `persistDomainResult`/`recordTerminalUsage`, so side effects emit exactly once per run. Metering was already idempotent (`idempotencyKey: runId`, P2002→findUnique). Proven by the `concurrent terminal finalization emits side effects exactly once` test. *Residual (smaller follow-up):* the side effects still run just after the committed terminal tx, so a controller crash in that narrow window loses them (under-count, never double-count) — closing it fully needs either folding the domain/metering writes into the terminal transaction or a `sideEffectsAt` marker that reconcile re-drives. Also add a `(scanId, fingerprint)` unique on SecurityFinding as defense-in-depth (today the CAS is what prevents duplicates, not a DB constraint).
5. **Backpressure to submitters** → when READY depth exceeds a watermark, `createRun` should 429 with `Retry-After` instead of unbounded queueing.

---

## Immediate, low-risk actions (in priority order)
1. **Done this session:** `dequeue(0)`→`dequeue(1)` (unwedge the loop).
2. Dedicated `brPop` connection in the controller (kills head-of-line blocking; fixes `/health/ready` hang).
3. Drop the `:members` dedup set; rely on CAS lease (removes the permanent-stuck failure mode).
4. Clean controller shutdown ordering + loop-liveness readiness (fixes crash-on-restart, enables auto-heal).
5. Stable `WORKER_ID` (stop ghost rows).
6. `availableAt`-driven backoff in reconcile; add the two indexes.
Items 2–4 are the durability-critical ones; 5–6 are hygiene.
