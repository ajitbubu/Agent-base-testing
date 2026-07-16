# Milestone 8 Completion Report

## Completion status

The repository implementation for Milestone 8 is complete and validated as a controlled-production baseline. This is not a claim that a customer-facing production environment is certified or approved for launch. The environment evidence and commercial approvals listed under Launch blockers remain mandatory.

## Architecture changes

- Added an active-passive regional control-plane model with tenant home-region, permitted/prohibited execution regions, AI, artifact, backup, runner, residency, health, capacity, replication-lag, migration, and failover policy.
- Added an isolated platform-administration plane distinct from tenant organization administration, with dedicated platform roles and deny-by-default permissions.
- Added centralized plans, tenant overrides, entitlement evaluation, idempotent usage metering, billing-provider abstraction, lifecycle events, reconciliation, corrections, invoices, credits, and signed offline licensing.
- Added configurable SLOs, error budgets, service catalog ownership, release/canary/blue-green controls, incident controls, public/private status, capacity forecasts, attributable costs, and operational maintenance.
- Added evidence-gated recovery and offboarding workflows. Neither can report success without the required subsystem, integrity, legal-hold, and independent-approval evidence.
- Preserved PostgreSQL as durable system of record, Prisma persistence, Redis queue hints, tenant-isolated repositories, execution-controller and worker boundaries, secret references, audit chains, immutable snapshots, and isolated workers/runners.

## Files changed

The Milestone 8 implementation is concentrated in:

- Persistence: `apps/api/prisma/schema.prisma`, `apps/api/prisma/seed.js`, and migrations `20260720000000` through `20260723000000`.
- Control plane: `apps/api/src/app.js`, `production.js`, `operations.js`, `services.js`, `repository.js`, `execution.js`, `ai-gateway.js`, `multi-engine.js`, and `runners.js`.
- Operations: `apps/api/src/operational-maintenance.js`, `local-restore-exercise.js`, API package scripts, and root workspace scripts.
- UI: `apps/web/app/page.js`, `organization-admin/page.js`, `platform-admin/page.js`, and `status/page.js`.
- Deployment: `.dockerignore`, API/controller/web Dockerfiles, `docker-compose.multiregion.yml`, and both Helm charts under `deploy/helm/`.
- API and product documentation: `docs/05-api-spec/openapi-platform-starter.yaml`, the root readiness checklist, technical/architecture/data/security documents, `docs/ADR-038` through `ADR-047`, Milestone 8 operations guides, and the per-service runbooks under `docs/09-devops/runbooks/`.
- Tests: `operations.unit.test.js`, `operations.integration.test.js`, expanded `production.unit.test.js`, entitlement/metering integration coverage, load smoke, and seed-safe repository/execution fixture cleanup.

The workspace also contains the preserved Milestones 2-7 changes; the working tree was already uncommitted, so no unrelated change was reset or overwritten.

## Migrations added

- `20260720000000_production_readiness`: regions, health, subscriptions, entitlements, metering, billing, licensing, flags, platform access, incidents, SLOs, backups, recovery, releases, onboarding, and offboarding foundations.
- `20260721000000_break_glass_approval_workflow`: independent approval and review evidence for emergency access.
- `20260722000000_commercial_launch_completion`: status, notification, cost, lifecycle, offboarding, provider, and commercial-operation records.
- `20260723000000_cost_aggregate_scope_key`: non-null platform/tenant aggregation scope and idempotent cost-rollup uniqueness.

All 12 repository migrations were applied successfully to the local PostgreSQL database.

## Regions supported and failover design

- Region definitions are data-driven; no commercial region list is hard-coded.
- The development seed enables `local`. `docker-compose.multiregion.yml` adds a `local-passive` controller/Redis simulation and explicitly does not claim managed database or object replication.
- Production routing starts active-passive. It considers tenant/project policy, classification, execution target, runner location, AI policy, capacity, health, failover state, and replication lag.
- Failover is allowed only to a healthy, permitted region within the tenant's residency boundary. There is no silent cross-region or cross-residency fallback.
- Region changes require independent approval plus residency, replication, backup, audit, queue, runner, secret-provider, and rollback gates.
- Full DR success additionally requires database/object recovery, queue reconstruction, audit verification, runner reconnection, secret-provider failover, and failback validation.

## Configured SLO objectives

These are objectives, not contractual SLAs:

| Service indicator | Initial objective |
| --- | ---: |
| Control-plane availability | 99.9% |
| Standard API read P95 | less than 500 ms |
| Execution-queue availability | 99.9% |
| Execution-start P95 | less than 60 seconds |
| Test-run completion reliability | 99.5% |
| Execution-submission durability | 99.99% |
| Result-persistence availability | 99.99% |
| Artifact availability | 99.9%, subject to provider durability |
| Audit-event durability | 99.99% |
| Customer-runner connectivity | 99.5% |
| AI-gateway availability | 99.0% |
| Notification delivery | 99.0% |

Error budgets, burn-rate thresholds, release freezes, measurement records, and service ownership/runbook metadata are persisted and configurable.

## Billing and entitlement design

- `BillingProviderRegistry` keeps Stripe, manual enterprise contracts, and later providers behind an interface. No payment-card data is stored.
- Webhooks require the exact raw body, configured signature verification, unique provider event IDs, and replay-safe processing.
- Billing lifecycle covers trials, activation, plan changes, invoice/payment outcomes, suspension/cancellation, credits, and contract updates.
- Usage corrections are additive and idempotent. Large corrections require a different approver and produce billing/audit evidence.
- Community, Professional, and Enterprise plans are seeded as configuration. Authorization never infers access from a plan name.
- Central entitlement checks cover users, projects, API definitions, executions/concurrency, retention, AI tokens, security/performance capacity, runners, regions, SSO, audit retention, plugins, and premium engines.
- Metering covers active use, projects/API operations, executions/duration/compute, worker resources, performance/security use, artifacts/transfer, AI tokens/cost, runners, and notifications. Records use idempotency keys and reproducible aggregation.
- Offline licenses are Ed25519-signed, locally validated, issued with dates/limits/features/version bounds, support grace and renewal, and accept checksummed revocation imports without continuous internet access.

## Administrative features

- Tenant administration: profile, memberships/roles, SSO metadata, service accounts, runners, pools, regional policy, retention, AI policy, compliance, usage, subscriptions, invoices, support access, and audit visibility.
- Platform administration: tenant inventory, regional/service health, subscriptions, anomalies, flags and kill switches, provider/engine/plugin state, incidents, maintenance, support/break-glass, reconciliation/corrections, licensing, recovery evidence, releases, lifecycle, capacity, and cost.
- Platform roles are separate from tenant RBAC: Platform Administrator, Billing Administrator, Support Engineer, Incident Commander, Compliance Administrator, and Release Manager.
- Support access requires customer approval followed by internal approval, a ticket/reason, least-privilege scopes, expiration, session metadata, revocation, audit, and review.
- Break-glass requires an active incident, MFA evidence, two independent authenticated approvals, restricted actions, real-time alert metadata, expiration/revocation, and mandatory review.
- Incident controls cover external AI, security scans, performance tests, all/tenant execution, runners, providers, region switch, maintenance, credential rotation, and support suspension.

## API surface

The OpenAPI document parses as OpenAPI 3 and contains 208 paths. Milestone 8 protects the specified region, subscription, billing, flag, support, incident, SLO, backup/recovery, licensing, onboarding, and offboarding endpoints. It also documents the new tenant/platform aggregate administration, region-migration approval, billing-adjustment approval, status subscription/publication, incident-control, cost/capacity, license renewal/revocation-import, API-lifecycle, and offboarding-advance endpoints.

Public access is limited to public status, status subscription, verified provider webhooks, health/readiness, and explicitly public validation flows. Tenant identity is derived from verified authentication, tenant reads remain scoped in repositories/services, cross-tenant resources are non-enumerating where appropriate, and platform endpoints require dedicated platform permissions.

## Onboarding and offboarding

- Onboarding persists `NOT_STARTED`, `IN_PROGRESS`, `BLOCKED`, `COMPLETED`, and `ABANDONED`, blocker evidence, completion time, and the exact 15-step guided sequence from organization creation through audit/evidence review.
- Offboarding requires the tenant request and independent compliance approval, then advances one evidence-producing step at a time: suspend activity, export, revoke users/service tokens, revoke runners, revoke secret references, legal-hold/retention check, provider-backed deletion, deletion verification, certificate issuance, billing/audit retention, and subscription closure.
- Active legal holds block destructive progress. Deletion is not accepted without an explicit destructive confirmation, provider evidence reference, and platform verification of remaining credentials/runners/secrets.

## Security controls

- Deny-by-default tenant and platform authorization; no request-supplied tenant identity is trusted.
- Platform/tenant admin separation, admin network policy, TLS ingress, WAF/rate-limit integration points, pod security, non-root/read-only filesystems, resource limits, PDBs, HPAs, and bounded scaling.
- Secret-reference-only payloads, token hashing, log masking, raw-body webhook verification, signed licenses/evidence/envelopes, append-only audit integrity, and no embedded production credentials.
- Independent approvals, MFA evidence, expiry, revocation, legal holds, audit records, and non-enumerating tenant isolation for sensitive operations.
- Image/SBOM/signing and external WAF/DDoS/runtime enforcement are documented supply-chain/deployment gates; their production evidence is environment-dependent.

## Tests and validation executed

- `npm run db:generate -w @aqp/api`: passed.
- `npm run db:migrate -w @aqp/api`: passed; 12 migrations, none pending after deployment.
- `npm run db:seed -w @aqp/api`: passed.
- `npm run lint`: passed for all workspaces.
- `npm run typecheck`: passed.
- `npm test`: 93/93 workspace tests passed (79 API, 1 controller, 1 customer runner, 12 worker).
- `npm run test:integration` with PostgreSQL/Redis: 65/65 passed.
- Seed-safe repository integration rerun after fixture correction: 2/2 passed.
- `npm run test:e2e`: 15/15 passed.
- `npm run test:queue-recovery`: 2/2 passed.
- `npm run test:security`: 29/29 passed.
- Billing tests: 3/3 passed. Multi-region routing simulations: 3/3 passed.
- Load smoke: 250 authenticated requests, concurrency 20, 0 failures, P95 37.59 ms against a 500 ms gate.
- Live endpoint smoke: public/private status, organization administration/governance, and platform overview all returned 200.
- OpenAPI parse: 208 paths.
- Helm lint: both charts passed; production render produced 29 resources including ingress, deployments, services, HPAs, PDBs, network policies, quotas, RBAC, and maintenance CronJob.
- Kubernetes isolation/policy tests: included in the passing security suite.
- Docker static checks: API, controller, and web Dockerfiles passed with no warnings.
- Production build: passed for API, controller, runner, worker, and optimized Next.js web routes.
- Operational maintenance: passed; no stale support, break-glass, or flag assignments remained at execution time.

## Disaster-recovery result

The guarded local PostgreSQL exercise completed successfully against an isolated temporary database:

- public tables restored: 160
- Prisma migrations verified: 12
- observed local restore time: 2 seconds
- production traffic switched: false
- temporary exercise database: removed

Queue restart and abandoned-lease recovery passed. Full DR records cannot pass without object, database, queue, audit, runner, secret-provider, and failback evidence. The local result is development evidence only and is not a production RPO/RTO claim.

## Production-readiness gaps and launch blockers

The code and repository artifacts are complete; controlled commercial launch remains blocked until a named production environment supplies dated, reviewed evidence for:

- managed PostgreSQL PITR and object-storage restore;
- real cross-region replication, DNS/traffic failover, runner reconnect, secret-provider failover, and failback;
- production OIDC and privileged MFA, PAM, KMS custody, key/certificate rotation;
- WAF, DDoS, runtime security, image signature admission, vulnerability remediation, and external penetration testing;
- production load/soak, regional capacity, synthetic monitoring, alert routing, on-call response, and support coverage;
- Stripe/enterprise invoice and notification-provider conformance, finance/tax approval, customer contracts;
- privacy/legal review, compliance-control evidence review, risk acceptance, and executive/security launch approval.

Known repository limitations are the Prisma 6 package-level configuration deprecation warning, Next.js multiple-lockfile workspace-root warning, the local multi-region simulation not reproducing managed data/object replication, and the lack of a Kubernetes API in the local environment for server-side admission dry runs. Helm rendering and policy tests pass.

## Recommended post-launch roadmap

1. Capture 30-90 days of SLO, error-budget, billing-reconciliation, support, and cost-margin evidence before defining contractual SLAs.
2. Rehearse managed regional failover/failback quarterly and automate evidence ingestion from PostgreSQL, object storage, DNS, KMS, secret providers, and runner fleets.
3. Add active-active metadata conflict handling only after active-passive operations meet recovery and residency objectives.
4. Integrate provider sandboxes and contract tests for billing, notifications, marketplace metering, tax, and enterprise invoicing.
5. Enforce signed images/SBOM policy at admission, complete independent penetration testing, and mature continuous control monitoring.
6. Replace Prisma's deprecated package configuration and set an explicit Next.js tracing root during the next dependency/tooling upgrade.
