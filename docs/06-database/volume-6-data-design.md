# Volume 6 - Data, AI, Security, DevOps, and Implementation

## Milestone 7 domain storage

Engine registry/policy, contract versions/verifications, security findings/governance, performance summaries/baselines, GraphQL versions, messaging/database references, quality-gate evidence, and plugin approvals are organization/project scoped and indexed. Raw performance time series are excluded from PostgreSQL. Worker-returned tenant identifiers are never persistence keys.

## Core relational entities

- organizations
- workspaces
- projects
- users and memberships
- roles and permissions
- api_definitions and api_versions
- api_operations
- environments and variable_sets
- secret_references
- test_suites, test_cases, test_versions, test_steps
- schedules and monitors
- test_runs, step_results, assertions
- artifacts and evidence
- audit_events
- ai_requests, ai_proposals, ai_feedback
- usage_records and entitlements

## Data principles

- UUID identifiers
- Tenant key on every tenant-owned table
- Append-only or versioned definitions for reproducibility
- Soft deletion only where recovery is needed; immutable audit remains independent
- Object storage for large evidence payloads
- Time-based partitioning for test-run and audit data at scale
- Row-level security as defense in depth

## Milestone 5 data domains

- Secret metadata: `secret_references`, `secret_provider_configs`, `secret_access_events`, and `secret_rotation_jobs`. There is intentionally no secret-value column.
- Tamper evidence: enriched `audit_events`, `audit_batches`, and `audit_integrity_checks`.
- Evidence: `evidence_bundles`, `evidence_artifacts`, and `artifact_hashes`; large production artifacts move to immutable object storage by URI.
- Retention: policies, assignments, jobs, legal holds, preservation requests, and deletion certificates.
- Governance: classifications, resource assignments, compliance frameworks, controls, mappings, reports, and privacy test templates.

All tenant queries include `organization_id`; project resources additionally include `project_id`. High-volume access, event, evidence, and retention queries have tenant/time or state/time indexes. Audit and evidence digests use canonical JSON so verification is reproducible across processes.

## Milestone 6 AI data domains

- Configuration: `ai_provider_configs`, `ai_model_configs`, and organization/project `ai_policies`. Provider credentials are reference strings, never values.
- Prompt governance: `ai_prompt_templates` and immutable `ai_prompt_versions` with schemas, compatibility, safety policy, evaluation state, and active selection.
- Invocation/usage: `ai_requests`, `ai_responses`, and `ai_usage_records`. Content defaults to no retention; hashes, routing, policy decision, redaction statistics, usage, cost, and latency remain auditable.
- Durable generation/review: `ai_generation_jobs`, `ai_generated_tests`, immutable `ai_generated_test_versions`, `ai_review_records`, and `ai_feedback`.
- Evaluation: versioned `ai_evaluation_datasets`, runs, and per-case results.
- Retrieval: classified/versioned `retrieval_documents` and `retrieval_chunks`, with JSON embeddings for portability and pgvector for default similarity search.
- Intelligence: coverage snapshots/findings, failure classifications, root-cause hypotheses, schema impacts, and maintenance recommendations.

Indexes lead with organization/project for tenant queries and add status/time or source/version fields for work queues and retrieval lifecycle. Application services always include tenant predicates; pgvector search joins tenant-owned active documents and filters classification before ranking. AI records participate in retention and legal hold by resource type. There are no cascade relations that allow a provider response to mutate source test/run records.

## AI architecture

AI operates through a provider-neutral gateway. Inputs pass through authorization, purpose validation, secret removal, sensitive-data redaction, retrieval, prompt templating, structured-output validation, policy checks, and human approval.

AI capabilities:

- Generate positive, negative, boundary, contract, and security test proposals
- Explain failures using evidence and historical context
- Detect likely schema-change impact
- Identify missing coverage and duplicate tests
- Recommend maintenance; never silently modify approved tests by default

## Security architecture

- OIDC/SAML federation and MFA
- Organization/project RBAC and optional ABAC
- Vault/cloud secret-manager integration
- TLS and encryption at rest
- Non-root, read-only worker containers
- Network egress policies
- Signed images and SBOM
- Append-only audit events
- SAST, SCA, container, IaC, and DAST gates
- Threat modeling for script execution, SSRF, data exfiltration, and tenant escape

## DevOps architecture

- Monorepo with independent deployable units
- CI stages: lint, unit, integration, contract, security, build, SBOM, sign, deploy
- GitOps promotion across development, QA, staging, and production
- Terraform for cloud resources
- Helm for Kubernetes deployments
- OpenTelemetry, Prometheus, Grafana, logs, traces, and alerting

## Implementation releases

### Release 1 - Product foundation

Authentication, tenants, OpenAPI import, REST tests, environments, worker execution, results.

### Release 2 - Enterprise execution

Queue, Kubernetes jobs, immutable snapshots, secrets, audit, schedules, notifications, CI gates.

### Release 3 - AI assistance

Test proposals, failure analysis, coverage recommendations, evaluation, cost controls, human review.

### Release 4 - Advanced quality

Contract, security, performance, GraphQL, messaging, database validation, production monitors.

### Release 5 - Enterprise deployment

Customer-hosted runner, private cloud, on-premises, data residency, CMK, DR, billing and entitlements.
# Milestone 8 production administration data

The Prisma model adds regional policy and health, plans/subscriptions/entitlements, immutable usage and billing ledgers, invoices/credits/approved adjustments, signed-license metadata and revocation imports, feature targeting, separate platform roles, support/break-glass sessions, incidents/maintenance/operational controls, public-private status and subscribers, customer notifications, SLO measurements/error budgets, backup/recovery evidence, releases/rollouts/API lifecycle, onboarding/offboarding/deletion certificates, service catalog, attributable cost records, aggregates, and capacity forecasts. Tenant-owned tables carry `organization_id` and are queried through token-bound service context. Indexes prioritize region health, tenant usage periods, invoice access, support expiry, incident timelines, status history, SLO windows, backup inventory, cost dimensions, and lifecycle jobs.
