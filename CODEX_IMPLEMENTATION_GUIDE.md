# Codex Implementation Guide

## Repository preparation

```bash
git init
git add .
git commit -m "Initial API Quality Platform specification and starter"
```

Push to a private Git repository and open it in Codex.

## Work in ordered milestones

### Milestone 1 - Persistence

Ask Codex to replace in-memory repositories with Prisma/PostgreSQL, preserving the control-plane/worker boundary. Require migrations, seed data, repository tests, and Docker integration tests.

### Milestone 2 - Authentication and tenancy

Add OIDC and tenant-aware RBAC. Require tests demonstrating that one organization cannot access another organization's data.

### Milestone 3 - Durable execution

Replace direct API-to-worker HTTP execution with a durable queue, immutable snapshots, cancellation, retry policy, heartbeats, and status events.

### Milestone 4 - Secure worker isolation

Create Kubernetes Job execution, non-root/read-only containers, limits, timeouts, egress policies, payload bounds, and cleanup.

### Milestone 5 - Secrets

Integrate Vault or a selected cloud secret manager. Store references only; resolve short-lived values in workers and mask evidence.

### Milestone 6 - AI provider

Configure credentials securely in Codex. Add a provider interface, OpenAI-backed implementation, structured outputs, redaction, approval workflow, audit, and mock tests. Never paste API keys in prompts.

## Prompt template

```text
Implement Milestone <N> from CODEX_IMPLEMENTATION_GUIDE.md.
Preserve architecture boundaries and public contracts.
Before editing, inspect the repository and summarize the intended changes.
Add unit, integration, security, and migration tests as applicable.
Run lint, tests, and build.
Update documentation and add an ADR for major decisions.
Do not commit secrets or weaken tenant isolation.
```

## Review gates

- Diff is reviewable and scoped to one milestone.
- Tests prove behavior, including negative authorization paths.
- No credentials or sensitive fixtures are introduced.
- Public schemas are versioned.
- Migration and rollback strategy are documented.
- Observability and operational impact are addressed.
