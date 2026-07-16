# Multi-engine quality architecture

Milestone 7 adds a versioned engine layer while retaining the control plane, PostgreSQL durability, Redis queue, execution controller, isolated worker, authentication, tenant repository, secrets, audit, evidence, retention, and AI review boundaries.

```mermaid
sequenceDiagram
  participant C as Authenticated client
  participant A as Tenant-scoped API
  participant Q as PostgreSQL and Redis
  participant E as Execution controller
  participant W as Isolated worker
  C->>A: Create execution plus Idempotency-Key
  A->>A: RBAC, ownership, target and safety policy
  A->>Q: Immutable engine snapshot and job
  A-->>C: 202 queued
  E->>Q: Lease compatible capability
  E->>W: Minimum payload and references
  W->>W: Resolve versioned engine and validate
  W-->>E: aqp-result/v1
  E->>Q: Persist using tenant from leased run
  Q-->>C: Query or SSE evidence
```

Routing considers type, protocol, approved version, schema compatibility, environment policy, pool capability, network, region, resources, runner type, and runner version. Production fails closed when supply-chain evidence is absent.

`aqp-test/v2` adds typed HTTP, GraphQL, publish, consume, database, wait, conditional, loop, extract, assert, cleanup, and plugin steps. V1 HTTP definitions migrate in memory. Results use `aqp-result/v1` with engine identity, status, timing, steps, findings, assertions, metrics, artifact references, errors, and metadata.

Workers receive one snapshot, bounded configuration, runtime variables, and secret references only. Worker tenant fields are ignored. Security/load targets require authorization. Broker messages, loops, waits, rows, timeouts, users, and requests are capped. Raw performance samples remain outside PostgreSQL.
