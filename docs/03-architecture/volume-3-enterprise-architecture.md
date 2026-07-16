# Volume 3 - Enterprise Architecture

## Multi-engine execution layer

The control plane resolves an approved engine version and snapshots its protocol, digest, compatibility, policy, and tenant context. PostgreSQL owns durable state, Redis notifies, the controller leases compatible workers, and isolated workers normalize results. Protocol/plugin adapters do not gain control-plane database access.

## Architecture style

Use a modular control-plane application initially, with a separately deployable execution controller and worker plane. Extract services when throughput, security isolation, or team ownership justifies it.

## Major components

- Web UI, CLI, IDE, CI clients
- CDN/WAF and API gateway
- Identity and access module
- Organization/project module
- API catalog
- Test management
- Environment and secret-reference service
- Scheduler and webhook service
- Reporting and audit
- AI orchestrator
- Durable execution queue
- Execution controller
- Isolated functional, contract, security, and performance workers
- PostgreSQL, Redis, object storage, OpenSearch
- OpenTelemetry-based observability

## Control-plane responsibilities

- Authoritative resource state
- Authorization
- Test-definition versioning
- Scheduling and execution requests
- Reporting and audit
- AI policy and model routing

## Execution-plane responsibilities

- Resolve short-lived execution inputs
- Run network calls in sandboxed workers
- Enforce CPU, memory, duration, response-size, and egress policies
- Redact evidence
- Publish signed completion events
- Terminate workers after execution

## Multi-tenancy

Every tenant-owned row, cache key, object, queue message, and log event must carry organization context. Tenant context is derived from authenticated claims, never from an untrusted request parameter alone.

## Deployment modes

- Shared SaaS control plane with shared worker pools
- Shared control plane with dedicated worker pool
- Dedicated database/storage and worker pool
- Customer-managed private cloud
- Air-gapped on-premises installation
- Customer-hosted outbound-only execution agent

## Architecture diagrams

See `diagrams/01-system-context.mmd` through `diagrams/08-ci-cd-flow.mmd`.
# Milestone 8 regional and administrative architecture

Production is organized as active-passive regional cells. The home-region policy is authoritative for control-plane writes and constrains execution, AI, artifacts, backups, and runners. Health-based failover may select only a pre-permitted region. Tenant and platform administration APIs use separate deployments and role systems. PostgreSQL remains the durable source for execution, policy, audit, entitlement, metering, and recovery evidence; regional Redis queues carry identifiers only. See `source/docs/PRODUCTION_ARCHITECTURE.md` and `source/docs/MULTI_REGION_DR.md`.
