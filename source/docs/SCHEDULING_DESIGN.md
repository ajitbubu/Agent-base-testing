# Scheduling — System Design

Recurring test runs and recurring compliance reports.

**Status:** proposed. Nothing here is built. Scheduling does not currently exist in this codebase:
no schedule model, no schedule endpoint, no scheduler loop.

## 1. Requirements

### Functional

| # | Requirement |
| --- | --- |
| F1 | Run a test on a recurring cadence (cron expression, tenant-local timezone) |
| F2 | Generate a compliance report on a recurring cadence, with a rolling reporting period |
| F3 | Create / list / update / pause / resume / delete schedules via API **and UI** |
| F4 | Show next fire time, last fire time, and last outcome |
| F5 | A schedule executes under an explicit, revocable identity |
| F6 | Every fire, skip, and failure is auditable |

### Non-functional

| # | Requirement | Target |
| --- | --- | --- |
| N1 | Fire accuracy | within 60s of the due time |
| N2 | Exactly-once per due window | no duplicate runs with N controllers |
| N3 | Availability | schedules survive controller restart, crash, and rolling deploy |
| N4 | Scale | 10k active schedules per deployment |
| N5 | Blast radius | a runaway schedule cannot exhaust a tenant's quota silently or starve other tenants |
| N6 | No new deploy unit | reuse existing processes |

### Constraints

- **Must reuse `ExecutionService.createRun`** ([execution.js:55](../apps/api/src/execution.js#L55)). It already enforces
  entitlements, concurrency/rate/daily quotas, secret-reference gating, pool assignment, region routing,
  and idempotency. A scheduler that writes `testRun` rows directly would bypass every one of those controls.
  This is the single most important constraint in this design.
- **Decided (D2): run-as requires an explicit service account.** No creator-identity fallback.
- **Decided (D1): one scheduler core, two job kinds** — `TEST_RUN` and `COMPLIANCE_REPORT`.
- No cron-parsing dependency exists today; one must be added.

### Explicit non-goals

- Not an uptime/synthetic monitoring product (no multi-region probes, no alerting rules). Alerting rides on
  the existing notification system if wired later.
- No sub-minute cadence. See §6.
- No backfill of historical report periods on first activation.

## 2. High-level design

The scheduler is **a third tick in the existing controller loop**, not a new service.

```text
                    ┌──────────────────────────────────────────┐
   POST /api/schedules ──▶│  api (:4000)                         │
   GET/PATCH/DELETE       │  validates cron, resolves service    │
                          │  account, computes first nextRunAt   │
                          └───────────────┬──────────────────────┘
                                          │ writes
                                          ▼
                              ┌───────────────────────┐
                              │  Postgres: Schedule    │
                              │  (nextRunAt indexed)   │
                              └───────────┬───────────┘
                                          │ polled every 1s
                      ┌───────────────────▼────────────────────┐
                      │  controller (:4200)  loop()            │
                      │    controller.reconcile()              │
                      │    controller.tick()      ← existing   │
                      │    aiProcessor.tick()     ← existing   │
                      │    scheduleProcessor.tick()  ← NEW     │
                      └───────────────────┬────────────────────┘
                                          │ CAS-claim due schedule
                                          ▼
                    ┌─────────────────────┴──────────────────────┐
                    │                                            │
                    ▼                                            ▼
        ExecutionService.createRun()              ComplianceService.generate()
        (as the schedule's service account)       (as the schedule's service account)
                    │                                            │
                    ▼                                            ▼
        existing queue → worker → run              ComplianceReport row
                    │                                            │
                    └──────────────┬─────────────────────────────┘
                                   ▼
                          ScheduleFire (audit row)
```

**Why the controller and not the API:** the controller loop is already N-instance safe (CAS-per-item, commit
`0d43c6d`) and already owns "work that happens without a user". The API's existing `setInterval` timers
([server.js:18-32](../apps/api/src/server.js#L18-L32)) are **not** N-safe — see §7.

**Why polling and not a timer wheel:** the loop already runs at 1s. An indexed `WHERE nextRunAt <= now`
query is O(due), not O(schedules), and gets N1's 60s accuracy with room to spare. A timer wheel would need
its own persistence and rebuild-on-restart. Not worth it at 10k schedules.

## 3. Deep dive

### 3.1 Data model

```prisma
enum ScheduleKind        { TEST_RUN COMPLIANCE_REPORT }
enum ScheduleStatus      { ACTIVE PAUSED DISABLED }
enum ScheduleFireOutcome { FIRED SKIPPED_OVERLAP SKIPPED_QUOTA FAILED }

model Schedule {
  id               String         @id
  organizationId   String         @map("organization_id")
  projectId        String?        @map("project_id")
  kind             ScheduleKind
  name             String
  status           ScheduleStatus @default(ACTIVE)

  cronExpression   String         @map("cron_expression")
  timezone         String         @default("UTC")

  // D2: required, no fallback. Revoking the account stops the schedule.
  serviceAccountId String         @map("service_account_id")

  // Kind-specific payload. TEST_RUN: { testId, variables?, environmentConfiguration?, timeoutMs? }
  // COMPLIANCE_REPORT: { reportType, frameworkId, periodDays }
  payload          Json

  nextRunAt        DateTime?      @map("next_run_at")   // null when not ACTIVE
  lastRunAt        DateTime?      @map("last_run_at")
  lastOutcome      ScheduleFireOutcome? @map("last_outcome")
  consecutiveFailures Int         @default(0) @map("consecutive_failures")

  createdByUserId  String?        @map("created_by_user_id")
  createdAt        DateTime       @default(now()) @map("created_at")
  updatedAt        DateTime       @updatedAt @map("updated_at")

  organization     Organization   @relation(fields: [organizationId], references: [id])
  serviceAccount   ServiceAccount @relation(fields: [serviceAccountId], references: [id])
  fires            ScheduleFire[]

  @@index([status, nextRunAt])          // the hot path: due-schedule scan
  @@index([organizationId, status])
}

model ScheduleFire {
  id           String              @id
  scheduleId   String              @map("schedule_id")
  firedAt      DateTime            @map("fired_at")
  dueAt        DateTime            @map("due_at")        // the window this fire belongs to
  outcome      ScheduleFireOutcome
  runId        String?             @map("run_id")        // TEST_RUN
  reportId     String?             @map("report_id")     // COMPLIANCE_REPORT
  error        String?
  schedule     Schedule            @relation(fields: [scheduleId], references: [id], onDelete: Cascade)

  @@index([scheduleId, firedAt(sort: Desc)])
}
```

`ScheduleFire` is the audit trail for F6 and answers "why didn't my schedule run?" — the question that has
no answer today. It records **skips**, not just fires. A schedule that silently does nothing is the worst
possible failure mode for this feature.

### 3.2 The fire algorithm

```js
async tick() {
  const now = this.now();
  const due = await this.client.schedule.findMany({
    where: { status: "ACTIVE", nextRunAt: { lte: now } },
    orderBy: { nextRunAt: "asc" },
    take: 50,                                   // bounded per iteration; loop runs at 1s
    include: { serviceAccount: true }
  });

  for (const schedule of due) {
    const dueAt = schedule.nextRunAt;
    const nextRunAt = nextFireAfter(schedule.cronExpression, schedule.timezone, now);

    // CAS-claim: mirrors reconcile()'s updateMany({ id, <unchanged field> }) pattern.
    // With N controllers exactly one wins the window; the losers see count 0 and move on.
    const claimed = await this.client.schedule.updateMany({
      where: { id: schedule.id, nextRunAt: dueAt, status: "ACTIVE" },
      data:  { nextRunAt, lastRunAt: now }
    });
    if (!claimed.count) continue;

    await this.fire(schedule, dueAt);           // never throws; records a ScheduleFire
  }
  return due.length > 0;                        // drives the loop's drain-while pattern
}
```

Three properties fall out of the CAS:

1. **Exactly-once per window (N2).** The claim advances `nextRunAt` off the value it was read at, so a
   second controller's `updateMany` matches zero rows.
2. **Skip, never catch up.** `nextFireAfter(..., now)` is computed from *now*, not from `dueAt`. If the
   controller was down for two hours, a `*/15` schedule fires **once** on recovery and resumes — it does not
   stampede eight runs. This is deliberate; see §5.
3. **A crash between claim and fire loses that window, not the schedule.** `nextRunAt` is already advanced,
   so the schedule self-heals on the next tick. Losing one window is strictly better than a poison-pill
   schedule that re-fires forever. §6 revisits this.

### 3.3 Run-as identity (D2)

`createRun` needs an auth context. The schedule has a `serviceAccountId`, so we build the same context shape
that token auth produces ([auth.js:83](../apps/api/src/auth.js#L83)) — **without** minting a token:

```js
function scheduleAuthContext(serviceAccount) {
  return { kind: "service", subjectId: serviceAccount.id, serviceAccountId: serviceAccount.id,
           organizationId: serviceAccount.organizationId, projectId: serviceAccount.projectId,
           organizationRole: null, projectRoles: [...] };
}
```

This matters more than it looks. `kind: "service"` is load-bearing: `createRun` gates secret access on
`secret.allowedServiceAccounts.includes(auth.serviceAccountId)` for service callers
([execution.js:~70](../apps/api/src/execution.js#L70)). So a scheduled run can only use secrets that were
**explicitly granted to that service account** — the schedule cannot borrow ambient authority. That check
already exists; we get it free by picking the right identity shape rather than inventing a `kind: "system"`
bypass.

**Revocation is the reason D2 chose this.** Deleting or revoking the service account must stop the schedule.
The FK gives us that for delete; for a disabled account we check at fire time and record
`FAILED` + auto-pause rather than silently executing.

### 3.4 API

| Method | Path | Permission |
| --- | --- | --- |
| `POST` | `/api/schedules` | `TEST_WRITE` (TEST_RUN) / `COMPLIANCE_MANAGE` (COMPLIANCE_REPORT) |
| `GET` | `/api/schedules?projectId=` | read on the project |
| `GET` | `/api/schedules/:id` | read |
| `PATCH` | `/api/schedules/:id` | as create |
| `POST` | `/api/schedules/:id/pause` \| `/resume` | as create |
| `POST` | `/api/schedules/:id/run-now` | as create — fire immediately, does not disturb `nextRunAt` |
| `DELETE` | `/api/schedules/:id` | as create |
| `GET` | `/api/schedules/:id/fires` | read — the "why didn't it run" view |

Create validates: cron parses; resulting interval ≥ `SCHEDULE_MIN_INTERVAL_SECONDS` (default 60); timezone is
a real IANA zone; service account belongs to the caller's org; `payload` matches the kind; and for
`TEST_RUN`, that the test exists in the project.

`POST /api/schedules/:id/run-now` exists so users can verify a schedule works without waiting for the window.
Without it the first feedback on a broken schedule is silence, which is exactly the experience we're fixing.

### 3.5 Compliance report scheduling

`payload = { reportType, frameworkId, periodDays }`. At fire time the period is computed as a rolling window
ending at `dueAt`:

```js
periodEnd   = dueAt
periodStart = dueAt - periodDays * 86400_000
```

We derive from `dueAt`, not `now`, so a late fire still produces the period the user asked for rather than one
skewed by controller lag. `ComplianceService.generate` already validates `periodStart < periodEnd`
([compliance.js:13](../apps/api/src/compliance.js#L13)).

### 3.6 Idempotency

`createRun` dedupes on `(organizationId, idempotencyKey)`. Derive the key deterministically:

```js
idempotencyKey = `schedule:${schedule.id}:${dueAt.toISOString()}`
```

This is defence in depth behind the CAS. Even if two controllers somehow both claimed a window (clock skew,
a future refactor breaking the CAS), the second `createRun` returns `duplicate: true` instead of running the
test twice. Two independent mechanisms, because a double-fire against a **production API** is a real-world
side effect we cannot retract.

### 3.7 Failure handling

| Condition | Behaviour |
| --- | --- |
| Previous run still active (`QUEUED`/`RUNNING`/`RETRYING`) | Record `SKIPPED_OVERLAP`, do not fire. A slow API must not pile up runs. |
| `createRun` throws 429 (`EXECUTION_QUOTA_EXCEEDED`) | Record `SKIPPED_QUOTA`. **Do not** count as a failure — quota is transient and shared. |
| `createRun` throws 4xx (bad test, secret revoked, entitlement off) | Record `FAILED`, increment `consecutiveFailures`. |
| Service account revoked/disabled | Record `FAILED`, auto-pause immediately (no point retrying). |
| `consecutiveFailures >= 10` | Auto-pause → `status: PAUSED`, emit audit event + notification. |
| Any unexpected throw | Caught in `fire()`, recorded, loop continues. One bad schedule never stalls the loop. |

Auto-pause exists because a permanently broken schedule otherwise burns quota and fills the audit log every
minute forever. Ten strikes is arbitrary but bounded; it's a config knob.

### 3.8 UI

Minimum to make it real (this app's UI is otherwise read-only — see
[ONBOARDING_A_SERVICE.md](ONBOARDING_A_SERVICE.md)):

- **Schedules page**: list with name, cadence (humanized: "every 15 minutes"), next fire, last outcome, status pill.
- **Create/edit drawer**: name, kind, test picker, cron field with a live "next 3 fires" preview, timezone, service account picker.
- **Detail**: recent `ScheduleFire` rows including skips, with reasons.
- Pause/Resume/Run-now buttons.

The cron field must preview next fires. Cron is write-only-memory for most people; a preview turns a
30-minute debugging session into a glance.

## 4. Scale and reliability

**Load.** Target 10k active schedules (N4). The due-scan is `WHERE status='ACTIVE' AND nextRunAt <= now`
against `@@index([status, nextRunAt])` — a bounded index range scan returning only due rows, ~O(50) per tick
with `take: 50`. At 1s intervals that's a sustained ceiling of 3000 fires/min, far above any realistic
tenant mix. The scan cost does not grow with total schedule count, only with due count.

**The real bottleneck is downstream, not the scheduler.** 10k schedules at `*/1` = 10k runs/min, which would
bury the worker pool. Three existing backstops absorb this: per-org `executions.concurrent` and
`executions.monthly` entitlements, the `perMinute`/`daily` limits in `createRun`, and `SKIPPED_OVERLAP`.
New: a `schedules.limit` entitlement per plan, and `SCHEDULE_MIN_INTERVAL_SECONDS`.

**Fairness.** `orderBy: nextRunAt asc` + `take: 50` is FIFO by due time and is **not** tenant-fair: one org
with 5k due schedules can monopolize consecutive ticks. At current scale this self-corrects within seconds.
If it bites, shard the scan by `hash(organizationId) % N`. Not worth building now (§6).

**Availability (N3).** Stateless: all state is in Postgres. Any controller can fire any schedule. Rolling
deploy loses at most the in-flight window of a claimed-but-unfired schedule. No leader election needed —
the CAS *is* the coordination, which is why this design has no ZooKeeper/etcd/Redis-lock dependency.

**Clock skew.** Controllers must agree on time within the 60s accuracy budget. CAS makes skew a
*duplicate-suppression* problem, and idempotency (§3.6) makes it a no-op. Document NTP as an ops requirement.

**Monitoring.** Add to the controller's existing `/metrics`:

```text
aqp_schedules_active            gauge
aqp_schedules_due_backlog       gauge    # due AND nextRunAt < now-60s  → we're behind (alert)
aqp_schedule_fires_total        counter  # by outcome
aqp_schedules_auto_paused_total counter  # alert: schedules dying quietly
```

`aqp_schedules_due_backlog` is the SLI for N1. Alert if > 0 for 5 minutes.

## 5. Trade-offs

**Skip missed windows vs. catch up.** Chosen: skip. Catch-up after an outage means a thundering herd of runs
against a customer's production API precisely when it may already be unhealthy — and the results would be
stamped with the wrong wall-clock intent anyway. Cost: a gap in the run history with no automatic backfill.
Mitigated by `ScheduleFire` making the gap *visible* rather than silent. This is the right default; if a
tenant genuinely needs backfill, that's a per-schedule `catchUp: true` flag later, not a default.

**Controller loop vs. dedicated scheduler service.** Chosen: the loop. Reuses proven N-safety, adds no deploy
unit (N6), no new failure domain. Cost: scheduling shares a process with execution reconciliation, so a
pathological schedule scan could add latency to job dispatch. Bounded by `take: 50`. Revisit if the loop's
p99 iteration time degrades.

**Polling vs. timer wheel / `pg_cron` / external scheduler.** Chosen: polling. Simplest thing that hits 60s
accuracy, and it keeps the logic in application code where the governance lives. `pg_cron` would put business
logic in the database and bypass `createRun` entirely — a non-starter given the §1 constraint. An external
scheduler (Temporal, Quartz) is a large operational dependency for what is fundamentally one indexed query.

**Service account required vs. creator identity (D2).** Chosen: required. Cost: real friction — a user cannot
create their first schedule without first creating a service account, and there is no UI for that today
(`POST /api/service-accounts/:id/tokens` is curl-only). **This friction is the main risk to adoption of this
feature** and is called out in §6. The alternative — schedules outliving their creator's employment — is an
audit finding in a product that sells auditability.

**Cron vs. simple intervals.** Chosen: cron + IANA timezone. "Every 15 minutes" and "1st of the month at
09:00 Europe/London" (the compliance case) both need expressing; intervals can't do the latter. Cost: a new
dependency (`cron-parser`, ~1 transitive dep, actively maintained) and DST edge cases — a `0 2 * * *`
schedule in a DST-shifting zone will skip or double a day per year. `cron-parser` handles this correctly;
we must not hand-roll it.

## 6. What I'd revisit as this grows

1. **Service-account UX (highest risk).** If adoption is poor, this is why. Fix forward with a "create a
   service account for this schedule" affordance in the create drawer — keeping D2's security property while
   removing the curl step.
2. **Lost window on crash-after-claim.** Currently we advance `nextRunAt` then fire. Under sustained crashes
   a schedule could silently skip repeatedly. A claim → `FIRING` state → fire → `ACTIVE` lease with a
   reaper would recover those windows. Deferred: it doubles the state machine to fix a rare case, and
   `aqp_schedule_fires_total` will show it if it's real.
3. **Tenant fairness** in the due scan (see §4). Shard by org hash when one tenant's schedule count
   approaches the per-tick budget.
4. **Alerting on failure.** Right now a failing scheduled run is only visible in the UI. Wiring
   `ScheduleFire.FAILED` into the existing notification system is what turns this from "scheduled tests" into
   actual monitoring — probably the highest-value follow-up.
5. **Sub-minute cadence** would need a real timer wheel and a different fairness story. Out of scope; if
   asked for, it likely means the customer wants synthetic monitoring, which is a different product.
6. **Catch-up / backfill** as an opt-in per schedule, if a compliance customer needs a missed monthly report.

## 7. Pre-existing issue found while designing this

Not part of this design, flagging per see-something-say-something:

**The API's periodic timers are not N-instance safe, and the shipped Helm chart runs many API instances.**

[api/src/server.js:18-32](../apps/api/src/server.js#L18-L32) runs audit verify/seal and retention evaluation
on bare `setInterval` in the API process, with no CAS, lease, or leader election, and **no plane-mode gate** —
I checked; the timers are unconditional.

The chart is not running one replica:

| Deployment | Replicas | HPA |
| --- | --- | --- |
| `api` | 3 | 3 → 20 |
| `admin-api` (same image, `ADMIN_PLANE_ONLY`) | 2 | 2 → 6 |

(`deploy/helm/aqp-control-plane/values.yaml:15-28`, `templates/api-plane.yaml:1,10,68-72` — both planes are
built from the same `$planes` list and the same entrypoint, so both run the timers.)

So in a default production install, **every hour between 5 and 26 pods concurrently call
`auditService.verify()` + `auditService.seal()` for every organization**, and daily the same for retention
evaluation. Concurrent sealing against a hash-chained audit log is not merely duplicated work — it is
concurrent mutation of the structure whose integrity this product sells, by the component that reports on it
(see ISSUE-001 in the QA report: the integrity panel is the thing customers look at).

This is invisible in local dev because `npm run dev` starts exactly one API process. It is the same class of
bug `0d43c6d` fixed for the controller, and it is the reason this design puts the scheduler in the controller
rather than next to these timers.

**Recommended fix** (out of scope here, worth its own change): move both timers into the controller loop
behind the same CAS pattern, or gate them on a `LEADER_ELECTION`/singleton plane. I have not verified whether
`seal()` is internally idempotent or transaction-guarded — that determines whether this is a live correctness
bug or "only" wasted work, and it should be checked before the next horizontally-scaled deploy.
