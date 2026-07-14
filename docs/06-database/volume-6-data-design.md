# Volume 6 - Data, AI, Security, DevOps, and Implementation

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
