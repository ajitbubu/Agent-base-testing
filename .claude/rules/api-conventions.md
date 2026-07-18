# API conventions (`source/apps/api`)

## Routes

- Registered in `src/app.js`, wrapped in `asyncRoute(handler)` so thrown errors reach the error
  middleware. Return the named error classes, not ad-hoc status codes.
- Per-request middleware builds tenant-scoped services onto `req`: `req.repository`
  (`TenantRepository`), `req.service` (`ControlPlaneService`), `req.executionService`,
  `req.entitlements`, `req.metering`, `req.secretService`, `req.auditService`. Reuse these;
  don't `new` a service in a handler.
- Project-scoped reads/writes: `requirePermission(req.auth, Permissions.X, projectId)` or
  `requireProject(repository, auth, projectId, permission)`.

## Auth & permissions

- `req.auth` is `{ kind: "user" | "service" | "runner", subjectId, organizationId, projectId, ... }`.
- Permissions resolve by role in `authorization.js` (`effectivePermissions`, `ROLE_PERMISSIONS`).
  `kind: "service"` gets `CICD_SERVICE_ACCOUNT` — `RUN_EXECUTE` yes, **`TEST_WRITE` no**.
- **Write-boundary invariant:** a service/agent principal can never author a canonical test.
  `ControlPlaneService.saveTest` rejects `kind === "service"` explicitly. AI/agent output must go
  through the review queue (`PENDING_REVIEW → APPROVED → PUBLISHED`) and be published by a human.

## Execution

- `ExecutionService.createRun(input, idempotencyKey)` is the ONLY sanctioned way to start a run —
  it enforces quota, secret-reference gating, pool assignment, region routing, and metering.
  Never write a `testRun` row directly. `input.testId` selects the test; `input.agentRunId`
  back-references an orchestration.
- Idempotency-Key is required; `createRun` dedupes on `(organizationId, idempotencyKey)`.
- Non-terminal run statuses: `QUEUED`, `ASSIGNED`, `RUNNING`, `RETRYING`. Terminal: `PASSED`,
  `FAILED`, `CANCELED`, `TIMED_OUT`, `DEAD_LETTERED`.

## Secrets

- **Secret-reference only.** Never accept or store a raw `apiKey`/`credential`/`secret` in a
  request body — the API rejects it. Values are `secret://...` references resolved at use time
  through the secret service, which writes an audit event.

## Serialization

- Prisma `BigInt` fields break `JSON.stringify`. Wrap responses that include them with the
  `jsonSafe(...)` helper (`app.js`) — it stringifies bigints. This bit `/api/organization-admin`
  once; if you add a route returning a model with BigInt columns, use `jsonSafe`.
