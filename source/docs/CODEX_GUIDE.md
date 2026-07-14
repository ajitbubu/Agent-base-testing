# Continue This Product in Codex

## Recommended approach

1. Download and unzip this repository.
2. Initialize Git:
   ```bash
   git init
   git add .
   git commit -m "Initial API Quality Platform starter"
   ```
3. Push it to a private GitHub repository.
4. Open the repository in Codex.
5. Give Codex one milestone at a time and require tests and documentation in every task.

## First Codex task

```text
Review this repository as a principal engineer. Preserve the control-plane/execution-plane architecture. Replace the API's in-memory repository with PostgreSQL using Prisma migrations. Add organization, project, test-case, and test-run entities, repository tests, seed data, and Docker-based integration tests. Do not add AI API calls yet. Update the README and architecture decision record.
```

## Second task

```text
Add OIDC authentication and tenant-aware RBAC. Every project, test, run, and API definition must be scoped to an organization. Add authorization tests proving that users cannot access another tenant's records.
```

## Third task

```text
Replace direct HTTP calls from the API to the worker with a durable execution queue. Introduce immutable execution snapshots, execution status events, retry policy, cancellation, and worker heartbeats. Keep local development simple.
```

## AI feature task

Before this task, configure an API key securely through Codex rather than pasting it into chat or committing it.

```text
Implement an AI-provider interface and an OpenAI-backed provider for generating API test proposals from an OpenAPI operation. Use structured output validated against the shared test schema. Redact authorization headers, secrets, and sensitive sample values before the model call. Require human acceptance before saving generated tests. Add mock-provider tests so CI does not call external services.
```

## Working rules for Codex

- One milestone per branch.
- Keep changes reviewable.
- Run tests before committing.
- Add an architecture decision record for major choices.
- Never paste secrets into prompts.
- Never allow generated tests to execute automatically without validation.
- Keep external AI calls behind an interface.
- Require tenant isolation tests.
- Maintain a threat model as the execution engine expands.
