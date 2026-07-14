# Architecture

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
  CONTROL --> OBJECT[(Object Storage)]
  CONTROL --> QUEUE[(Queue / Temporal)]
  QUEUE --> CONTROLLER[Execution Controller]
  CONTROLLER --> JOBS[Kubernetes Jobs]
  JOBS --> TARGETS[Customer APIs]
  CONTROL --> AUDIT[Immutable Audit Stream]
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

- Kubernetes Job per run
- non-root user
- read-only filesystem
- CPU, memory, time, and payload limits
- egress network policies
- signed container images
- no host access
- secret masking
- automatic worker deletion
