# Onboarding a Service, Scheduling, and Reports — Step by Step

Every command here was run against a local stack on 2026-07-16 and produced the response shown.

## Read this first: what actually exists

If you have been hunting for the button to schedule a report, **stop — there isn't one.** Three of the
things the navigation implies are not implemented. This is not a configuration mistake.

| What you want | Status | Reality |
| --- | --- | --- |
| Onboard a new service | **Works, API only** | No UI. Every create path is `curl`. |
| Environments (base URLs) | **Does not exist** | Page says "coming soon". Base URL lives inside the test definition. |
| Test Suites | **Does not exist** | No model. The nav item is a label with no entity behind it. |
| Schedule a run | **Does not exist** | No model, no endpoint, no scheduler. Use your own cron — see below. |
| Reports | **Exists, API only** | Compliance reports + evidence bundles. No UI generate/download. |

Verified absences: zero `Environment`/`TestSuite`/`Schedule`/`Monitor`/`Cron` models in
`apps/api/prisma/schema.prisma`; zero schedule/cron routes in `apps/api/src/app.js`; zero cron logic in
`apps/controller/src/server.js`. The Import OpenAPI button is literally `disabled`
([catalog/page.js:15](../apps/web/app/catalog/page.js#L15)).

**The UI is read-only apart from two actions:** "Run selected test" and "Generate test with AI". Everything
else needs a token and curl.

## Setup: get a token

```bash
cd source
export T=$(set -a; . ./.env; set +a; npm run --silent auth:dev-token -w @aqp/api -- dev-owner org-demo | tail -1)
```

Valid 12h. For automation use a service-account token instead (see Scheduling).

---

## Part 1 — Onboard a new service

### Step 1: create a project

```bash
curl -s -X POST http://localhost:4000/api/projects \
  -H "Authorization: Bearer $T" -H "Content-Type: application/json" \
  -d '{"name":"Users Service"}'
```

→ `201` with the new project id. **Save it** — you need it next, and there is no UI to create one.

```json
{ "id": "Nue1eIS6WOeTIR1qxVdqF", "organizationId": "org-demo", "name": "Users Service" }
```

The project appears immediately in the header dropdown, and the app deep-links by
`?projectId=<id>` ([useProjectId.js:9](../apps/web/hooks/useProjectId.js#L9)).

### Step 2: create a test

**This is where most people get a 400.** The request body *is* the test definition, flat, with `projectId`
alongside it. There is **no `definition` wrapper** — `saveTest` calls `validateTestDefinition(input)` on the
whole body ([services.js:42-43](../apps/api/src/services.js#L42-L43)). Wrapping it fails with the
confusing `"Test name is required"` even though you supplied a name.

```bash
curl -s -X POST http://localhost:4000/api/tests \
  -H "Authorization: Bearer $T" -H "Content-Type: application/json" -d '{
  "projectId": "Nue1eIS6WOeTIR1qxVdqF",
  "name": "Get user 1",
  "environment": { "baseUrl": "https://jsonplaceholder.typicode.com" },
  "steps": [{
    "id": "get_user",
    "name": "Fetch user",
    "request": { "method": "GET", "url": "{{baseUrl}}/users/1", "headers": { "Accept": "application/json" } },
    "assertions": [
      { "type": "status", "operator": "equals", "expected": 200 },
      { "type": "json_path", "path": "$.id", "operator": "equals", "expected": 1 },
      { "type": "response_time", "operator": "less_than", "expected": 3000 }
    ]
  }]
}'
```

→ `201`.

**`environment.baseUrl` is how you point at your service.** This is the answer to "where do I configure the
environment" — you don't, it goes in the test, and `{{baseUrl}}` interpolates it. That is also why the demo
works with no Environments page.

Required by the validator ([test-schema/src/index.js:29-47](../packages/test-schema/src/index.js#L29-L47)):
`name`, at least one step, each step with `id` and a `request.method` + `request.url`.

### Step 3: run it

Either click **Run selected test** in the UI (after switching the project dropdown), or:

```bash
curl -s -X POST http://localhost:4000/api/tests/<TEST_ID>/run \
  -H "Authorization: Bearer $T" -H "Content-Type: application/json" \
  -H "Idempotency-Key: $(uuidgen)" -d '{}'
```

→ `202 {"id":"y4py05H6Ku0LbZg9Xt6kF","status":"queued","duplicate":false}`

The `Idempotency-Key` header is required for safe retries; reusing one returns `duplicate: true` instead of
running twice.

### Step 4: read the result

```bash
curl -s -H "Authorization: Bearer $T" \
  "http://localhost:4000/api/projects/<PROJECT_ID>/runs"
```

Or open `http://localhost:3000/?projectId=<PROJECT_ID>`. Verified end-to-end: the run completed **passed**
in 87 ms and the dashboard showed 100% pass rate.

### Optional: import an OpenAPI spec

The button is disabled, so this is curl-only:

```bash
curl -s -X POST http://localhost:4000/api/projects/<PROJECT_ID>/api-definitions \
  -H "Authorization: Bearer $T" -H "Content-Type: application/json" \
  --data @openapi.json
```

Two caveats:
- `POST /api/openapi/import` looks similar but **does not persist** — it returns a summary and writes nothing
  ([app.js:279](../apps/api/src/app.js#L279)).
- The Catalog page lists `/api/contracts`, **not** api-definitions, so an imported spec will not appear there.
- Importing a spec does **not** generate tests. You still write them by hand (Step 2) or via the AI Workspace.

---

## Part 2 — Scheduling: why it's failing

**It is failing because the feature does not exist.** There is no schedule model, no schedule endpoint, and
no scheduler loop. The controller's loop ([controller/src/server.js:53](../apps/controller/src/server.js#L53))
drains the queue; it does not trigger anything on a timer. Nothing you configure in the UI will make a run
recur.

The two recurring timers that do exist are internal housekeeping only — audit sealing
(`AUDIT_VERIFY_INTERVAL_MS`, 1h) and retention evaluation (`RETENTION_EVALUATION_INTERVAL_MS`, 24h). Neither
can run tests, despite one being named `retention-scheduler`.

### The workaround: drive it from your own cron

**Step 1 — issue a long-lived service-account token** (the 12h dev token is useless for cron). `service-ci-demo`
is already seeded:

```bash
curl -s -X POST http://localhost:4000/api/service-accounts/service-ci-demo/tokens \
  -H "Authorization: Bearer $T" -H "Content-Type: application/json" \
  -d "{\"expiresAt\":\"$(date -u -v+90d +%Y-%m-%dT%H:%M:%SZ)\"}"
```

→ `201 {"token":"aqp_sa_...","tokenPrefix":"aqp_sa_...","expiresAt":"..."}`

A future `expiresAt` is **required** — there is no never-expiring token, so put rotation on your calendar.
The token is shown once. Verified: this token successfully triggers a run.

**Step 2 — cron it:**

```bash
# every 15 minutes
*/15 * * * * curl -sS -X POST http://localhost:4000/api/tests/sample-get-todo/run \
  -H "Authorization: Bearer $AQP_TOKEN" \
  -H "Idempotency-Key: $(uuidgen)" -H "Content-Type: application/json" -d '{}' >/dev/null
```

Generate a fresh `Idempotency-Key` per invocation — a fixed key means every run after the first is
deduplicated into a no-op.

**Or GitHub Actions** (`.github/workflows/ci.yml` currently has no `schedule:` trigger — you add one):

```yaml
on:
  schedule:
    - cron: "*/15 * * * *"
jobs:
  run-api-tests:
    runs-on: ubuntu-latest
    steps:
      - run: |
          curl -sS --fail -X POST "$AQP_URL/api/tests/$TEST_ID/run" \
            -H "Authorization: Bearer ${{ secrets.AQP_TOKEN }}" \
            -H "Idempotency-Key: ${{ github.run_id }}-${{ github.run_attempt }}" \
            -H "Content-Type: application/json" -d '{}'
```

Note this fires the run but does not wait for or assert the result. To gate CI on the outcome, poll
`GET /api/test-runs/<runId>` until `completedAt` is set, then check `status`.

---

## Part 3 — Reports

There is **no test-run report object**. The run record *is* the report
(`GET /api/test-runs/:runId`, plus `/artifacts` and `/events`). No export, no PDF, no share link.

Two real report concepts exist, both API-only:

### Compliance reports — built from audit events, not test results

```bash
curl -s -X POST http://localhost:4000/api/compliance/reports \
  -H "Authorization: Bearer $T" -H "Content-Type: application/json" \
  -d '{"reportType":"test_execution_history","frameworkId":"soc2",
       "periodStart":"2026-07-01T00:00:00Z","periodEnd":"2026-07-31T23:59:59Z"}'
```

Then `GET /api/compliance/reports/:reportId`. 11 types are available
([compliance.js:5](../apps/api/src/compliance.js#L5)): `user_access`, `role_changes`, `secret_access`,
`test_execution_history`, `api_security_testing`, `data_masking_validation`, `retention_operations`,
`runner_registration`, `policy_violations`, `audit_integrity`, `evidence_bundle_integrity`.

`periodStart` must be before `periodEnd` or you get a 400. Every report carries a disclaimer that the
mappings do not certify compliance. The Governance page lists *frameworks* only — it never calls this
endpoint, so a generated report will not show up there.

### Evidence bundles — per run, signed and verifiable

```bash
curl -s -X POST http://localhost:4000/api/test-runs/<RUN_ID>/evidence/generate -H "Authorization: Bearer $T"
curl -s http://localhost:4000/api/evidence/<BUNDLE_ID>/download -H "Authorization: Bearer $T" -O
```

`/verify` re-checks the signature and hash chain. This is the closest thing to "a report for a test run".

---

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| `400 "Test name is required"` — but you sent a name | You wrapped the body in `definition`. Send it flat. |
| `400 "A future expiresAt is required"` | Service tokens must have a future expiry; there is no permanent token. |
| Scheduled run never fires | Expected — there is no scheduler. Use cron. |
| Second cron run does nothing, `duplicate: true` | You reused a fixed `Idempotency-Key`. Generate one per run. |
| Imported OpenAPI doesn't appear in Catalog | Catalog lists `/api/contracts`, not api-definitions. |
| Import button does nothing | It is `disabled` in the source. Use curl. |
| Empty app, no way to create anything | Expected on an empty DB. Run `npm run db:seed`, or create via API. |
| Runs list shows a random id instead of a test name | It renders `testCaseId`. Seeded ids are readable (`sample-get-todo`); API-created ones are nanoids. |
| Run stuck in `RETRYING` | The `pool-local-demo` execution pool is enabled. Disable it — see [AI_WORKSPACE_LOCAL_GUIDE.md](AI_WORKSPACE_LOCAL_GUIDE.md). |

## The honest summary

To onboard a service today: **create project → create test with `environment.baseUrl` → run**, all by curl
except the run. To schedule: **use your own cron against the run endpoint with a service-account token.**
To report: **compliance reports and evidence bundles, by curl.**

The gap between what the navigation promises (Test Suites, Environments) and what exists is the real source
of confusion, not anything you configured wrong.
