# Production Architecture and Operating Model

Milestone 8 introduces a production-administration plane without changing the control-plane, PostgreSQL, Redis queue, controller, worker, customer-runner, or governed AI boundaries. Tenant traffic and platform administration use separate Kubernetes deployments and Services. The application also denies routes that do not belong to its configured plane.

## Regional topology

The initial topology is active-passive per deployment cell. Each organization has one authoritative home region. API reads, writes, execution, AI processing, artifacts, backups, and private runners are evaluated against `tenant_region_assignments`. A failover candidate must be healthy and already permitted; the router returns an error instead of silently crossing a residency boundary. Active-active remains a future design and requires conflict resolution, globally idempotent writes, and tested multi-writer data services.

```mermaid
flowchart LR
  DNS[Health-aware traffic manager] --> A[Active regional control plane]
  DNS -. failover after approval .-> P[Passive regional control plane]
  A --> PG[(Regional PostgreSQL primary)]
  PG --> R[(Cross-region replica)]
  A --> Q[Regional Redis queue]
  A --> O[Regional object storage]
  A --> W[Regional workers and runners]
  P --> R
  P --> OP[Replicated object storage]
```

The control plane owns identity, authorization, tenant configuration, execution snapshots, metering, audit, and region policy. Regional execution owns ephemeral compute and minimum payload delivery. Object storage owns artifact bytes; PostgreSQL stores tenant-filtered metadata and integrity references. Secret providers retain secret values. Traffic management owns health-based routing, but operators authorize tenant-affecting failover.

Web, tenant API, admin API, and execution-controller deployments are independently replicated, disruption-budgeted, topology-spread, probe-gated, and bounded by autoscaling limits. Web and tenant API scale on resource and request signals; API also uses latency. Controllers use CPU, durable backlog, oldest-job age, and concurrency. Workers, performance engines, retrieval work, and other untrusted executions remain quota-bounded Jobs instead of gaining a long-lived control-plane identity. The AI gateway remains a centralized API boundary and can later split into its own deployment without changing policy or provider interfaces.

## Production service catalog

`production_services` records service owner, tier, SLO references, dependencies, runbook and dashboard locations, alert and escalation policies, capacity model, recovery tier, classification, and retention policy. Seed entries are development examples and must be replaced with real on-call groups and URLs before launch.

The runnable service runbooks are under `docs/09-devops/runbooks`. The public ingress is opt-in and carries rate-limit/TLS annotations; the administration Service has no public ingress by default and accepts ingress only from a labeled administrative namespace. Production values must bind these controls to the selected WAF, DDoS, certificate, telemetry, and identity services.

## Administrative boundary

Platform roles are independent of organization and project RBAC. `PLATFORM_ADMIN`, `BILLING_ADMIN`, `SUPPORT_ENGINEER`, `INCIDENT_COMMANDER`, `COMPLIANCE_ADMIN`, and `RELEASE_MANAGER` grant narrowly scoped platform permissions. Project roles never grant billing or global administration. Support access requires a ticket, reason, explicit scopes, customer approval, platform approval, expiry, recording metadata, and termination audit. Break-glass requires an incident, MFA assertion, two distinct approvals, bounded duration, alerts, revocation, and post-review metadata.

## Data flows

```mermaid
sequenceDiagram
  participant C as Tenant client
  participant A as Regional API
  participant P as Policy services
  participant D as PostgreSQL
  participant Q as Redis queue
  C->>A: POST test run + idempotency key
  A->>P: RBAC, entitlement, kill-switch, residency checks
  P->>D: tenant-filtered policy and quota reads
  A->>D: immutable snapshot + run + usage record
  A->>Q: job identifier only
  A-->>C: 202 queued + assigned region
```

No billing claim in the product is a contractual SLA. SLOs remain internal objectives until production measurements, contractual review, support coverage, and operating evidence are approved.

The repository provides a controlled-production implementation baseline, not a declaration that an environment is ready. `COMMERCIAL_LAUNCH_ACCEPTANCE.md` separates repository-verifiable gates from external launch evidence.
