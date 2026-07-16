# Volume 4 - UX and Product Design

## Milestone 7 workspaces

The quality lab exposes engine registry, contracts and compatibility, security scan/findings/triage/risk acceptance, performance scenario/baseline comparison, GraphQL schemas, messaging workflows, database templates, mixed workflows, quality gates, release dashboard, and plugin administration. Dangerous production actions require explicit context, permission, review, confirmation, and audit outcome.

## Information architecture

Primary navigation:

1. Home
2. API Catalog
3. Test Suites
4. Runs
5. Environments
6. Monitors
7. Reports
8. AI Copilot
9. Integrations
10. Administration

## Core screens

- Organization and workspace switcher
- Project dashboard
- OpenAPI import wizard
- API operation inventory
- Test editor with request, variables, assertions, extraction, and hooks
- Visual suite flow
- Environment and secret-reference manager
- Execution console
- Failure-analysis panel
- Coverage dashboard
- CI/CD integration setup
- Schedules and monitors
- Audit explorer
- User, role, and policy administration

## Feature-level product flow

- Discover: import specifications and inventory APIs.
- Design: create tests manually or from AI proposals.
- Configure: select environments, credentials, data, and policies.
- Execute: trigger from UI, CLI, CI, schedule, or API.
- Diagnose: inspect evidence and deterministic/AI classification.
- Govern: approve, version, audit, and enforce quality gates.
- Improve: analyze coverage, flaky tests, trends, and API changes.

## UX requirements

- Keyboard-operable primary workflows
- Empty, loading, error, permission-denied, and partial-result states
- Persistent run status and resumable navigation
- Clear distinction between generated suggestions and approved tests
- Inline warnings when a payload may contain sensitive data
- Redaction preview before evidence export
- Responsive support for dashboard and review workflows

## Design-system guidance

- Use semantic status tokens: success, warning, failure, running, queued, canceled.
- Avoid color-only signaling.
- Use monospace typography for requests, responses, paths, and assertions.
- Use progressive disclosure for advanced configuration.
# Milestone 8 administration experiences

Organization administration groups identity/SSO, service accounts, region policy, pools/runners, providers, retention/audit, usage/invoices, backups/privacy, onboarding, and offboarding. Platform administration is a distinct workspace for tenants, plans/entitlements, global flags and kill switches, regional health, capacity/SLOs, providers/engines/plugins, incidents/maintenance/status, support/break-glass review, licenses, releases, recovery exercises, and cost. Destructive controls require confirmation, reason, scope, expiry or schedule, and visible audit correlation.
