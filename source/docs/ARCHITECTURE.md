# Architecture

Milestone 7 adds the versioned multi-engine layer described in [MULTI_ENGINE_ARCHITECTURE.md](./MULTI_ENGINE_ARCHITECTURE.md). REST functional, contract, security, performance, GraphQL, messaging, and database validation all use the durable controller and isolated worker boundary.

## Current starter topology

```mermaid
flowchart LR
  UI[Next.js Web] --> API[Express Control Plane]
  API --> WORKER[Execution Worker]
  WORKER --> TARGET[Target API]
  API --> MEM[(MVP In-memory Repository)]
```

## Production target topology

```mermaid
flowchart TB
  UI[Web / CLI / CI] --> GATEWAY[API Gateway]
  GATEWAY --> CONTROL[Modular Control Plane]
  CONTROL --> PG[(PostgreSQL)]
  CONTROL --> REDIS[(Redis)]
  REDIS --> EC[Execution Controller]
  PG --> EC
  EC --> K8S[Kubernetes API]
  K8S --> JOBS[One restricted Job per attempt]
  RUNNERS[Customer runners] -->|outbound-only lease channel| CONTROL
  RUNNERS --> CUSTOMERJOBS[Customer Docker or Kubernetes isolation]
  CONTROL --> OBJECT[(Object Storage)]
  CONTROL --> QUEUE[(Queue / Temporal)]
  QUEUE --> CONTROLLER[Execution Controller]
  CONTROLLER --> JOBS[Kubernetes Jobs]
  JOBS --> TARGETS[Customer APIs]
  CONTROL --> AUDIT[Immutable Audit Stream]
  CONTROL --> SECRETS[Vault / cloud secret managers]
  CONTROL --> EVIDENCE[Signed evidence manifests]
  CONTROL --> RETENTION[Retention and legal holds]
  CONTROL --> AI[AI Orchestrator]
```

## Architectural principles

1. Declarative and portable test definitions.
2. Immutable test-run snapshots.
3. Control-plane and execution-plane separation.
4. Tenant context on every resource.
5. Secrets resolved only for short-lived workers.
6. External model calls receive redacted context only.
7. Start as a modular monolith; extract services based on scale and ownership.
8. Customer-hosted runners make outbound-only connections.
9. Every tenant has an explicit home region; failover must remain inside permitted residency boundaries.
10. Platform administration and billing roles are separate from tenant/project RBAC and use a separate deployment plane.
11. Plans configure entitlements; they never become authorization roles.
12. PostgreSQL usage and recovery records are reproducible evidence, not mutable counters.

## Milestone 8 production topology

Regional cells run separate tenant API and restricted admin API deployments. Health-aware traffic management targets the active cell. A passive cell holds replicated databases and objects but receives tenant traffic only after an authorized recovery decision. Regional execution queues and workers minimize cross-region payload movement. `tenant_region_assignments` is checked before enqueue, and immutable snapshots record the selected region. See `PRODUCTION_ARCHITECTURE.md` for the ownership map and `MULTI_REGION_DR.md` for failover and failback.

## Service boundaries

- Identity and access
- Organizations and projects
- API catalog
- Test management
- Environment and secret references
- Execution orchestration
- Results and reporting
- Notification
- Audit
- AI orchestration

## Worker hardening required before production

- Kubernetes Job per attempt, implemented through the execution-provider abstraction
- non-root user
- read-only filesystem
- CPU, memory, time, and payload limits
- egress network policies
- signed container images
- no host access
- secret masking
- automatic worker deletion and orphan reconciliation

Execution pools bind capability, provider, namespace, resource profile, network policy, organization, and optional project. Shared and tenant pools are controller-driven; customer-hosted pools are runner-pulled. PostgreSQL remains authoritative and Redis contains only job identifiers.

## Milestone 5 governance plane

Secret inventory stores provider references only. The execution service derives references from approved test content, validates tenant/project ownership and service-account assignment before enqueue, and delegates value resolution to the isolated execution environment. A single masking engine protects every persistence and telemetry boundary.

Audit events form a serialized hash chain per organization and can be sealed, signed, archived, and periodically verified. Terminal runs can produce `aqp-evidence/v1` manifests with individually hashed masked artifacts. Retention uses legal-hold-first precedence and durable deletion jobs. Classification drives masking, retention, evidence handling, and future model routing. Compliance mappings report evidence coverage without claiming certification. See `COMPLIANCE_CONTROLS.md` and ADR-009 through ADR-016.

## Milestone 6 AI quality plane

The control plane owns a centralized provider-neutral AI gateway. Authentication/RBAC and tenant repositories run before it; policy resolution, classification, minimization, masking, injection/secret scanning, quota/cost checks, evaluated prompt selection, tenant retrieval, route selection, retry/fallback/circuit state, usage, hashes, and audit are enforced inside it. Provider adapters cannot access execution workers or tenant permissions.

AI generation uses a PostgreSQL durable job consumed by the existing execution controller. The controller persists candidates only after deterministic schema/safety validation. Human review and explicit publication are control-plane transitions; publication creates an immutable test version and cannot enqueue execution. Failure intelligence, coverage, schema impact, and maintenance recommendations are evidence-linked advisory records.

PostgreSQL/pgvector is the default retrieval store. Tenant, project, lifecycle, and classification are filtered before similarity. An interface preserves an external-vector option if it can meet the same isolation contract. See `AI_ARCHITECTURE.md`, diagrams 19–21, and ADR-017 through ADR-026.
