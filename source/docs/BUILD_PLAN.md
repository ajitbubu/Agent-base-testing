# Product Build Plan

## Milestone 1 — Vertical slice

- OpenAPI JSON import
- REST request builder
- status, JSON path, header, and latency assertions
- manual execution
- run result display
- JSON/YAML test format
- local Docker development

## Milestone 2 — Persistence and collaboration

- PostgreSQL repository
- migrations
- organizations, workspaces, and projects
- users and RBAC
- test versioning
- environments
- secret references
- audit events

## Milestone 3 — Distributed execution

- queue
- execution controller
- Kubernetes Jobs
- immutable snapshots
- retries and cancellation
- streaming status
- object storage
- customer-hosted agent

## Milestone 4 — Enterprise delivery

- OIDC and SAML
- CI/CD quality gates
- schedules
- Slack, Teams, Jira, and webhooks
- retention policies
- usage quotas
- on-premises Helm installation

## Milestone 5 — AI assistance

- OpenAPI-to-test generation
- negative and boundary case generation
- failure classification
- coverage recommendations
- schema-change impact analysis
- human approval workflow
- prompt and generation audit

## Milestone 6 — Advanced testing

- contract testing
- GraphQL
- security scanning
- k6 performance testing
- Kafka and database validation
- synthetic production monitoring

## Definition of MVP success

A user can import an OpenAPI specification, configure a non-production environment, create or generate tests, run them, diagnose failures, and enforce the suite in CI.
