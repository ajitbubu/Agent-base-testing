# Durable execution operations

## State transitions

`queued -> assigned -> running -> passed|failed`

`assigned|running -> retrying -> assigned|dead_lettered`

`queued|assigned|running|retrying -> canceled`; `assigned|running -> timed_out`.

Terminal states are immutable. Invalid transitions return conflict errors or are ignored when a late worker result follows cancellation.

## Local operation

Start PostgreSQL, Redis, controller, and worker with `docker compose up -d`. The application `npm run dev` also starts API, controller, worker, and web processes. Generate a development token as documented in the README, then enqueue:

```bash
curl -X POST http://localhost:4000/api/test-runs \
  -H "Authorization: Bearer $TOKEN" \
  -H "Idempotency-Key: example-1" \
  -H "Content-Type: application/json" \
  -d '{"testId":"sample-test","executionType":"functional","variables":{}}'
```

Use `/api/test-runs/{id}/events` for SSE, `/api/execution/health` for queue/worker health, and `/api/metrics` for Prometheus text metrics. The optional Redis Commander dashboard is started with `docker compose --profile dev-tools up queue-dashboard`; its local credentials must never be used in production, and the service is disabled unless that profile is selected.

## Recovery runbook

If Redis restarts, leave PostgreSQL and the controller running; reconciliation republishes ready identifiers. If a worker disappears, its lease expiry creates a retry event and the heartbeat monitor marks it offline. Inspect `dead_letter_jobs` after repeated failures. Resolve the underlying worker/target issue before manually implementing a future redrive operation. Readiness requires PostgreSQL and Redis; liveness only proves the process is running.
