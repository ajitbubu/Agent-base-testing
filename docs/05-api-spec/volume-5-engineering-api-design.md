# Volume 5 - Engineering and API Design

## API conventions

- REST JSON APIs using OpenAPI 3.1
- Resource-oriented URLs
- Cursor pagination
- Idempotency keys for create/run operations
- Optimistic locking using resource version or ETag
- RFC 7807-compatible problem responses
- Correlation IDs on every request

## Representative endpoints

```text
POST   /v1/organizations
GET    /v1/projects
POST   /v1/projects/{projectId}/api-definitions:import
GET    /v1/projects/{projectId}/operations
POST   /v1/projects/{projectId}/test-cases
POST   /v1/test-suites/{suiteId}/runs
GET    /v1/test-runs/{runId}
POST   /v1/test-runs/{runId}:cancel
POST   /v1/ai/test-proposals
POST   /v1/ai/failure-analysis
GET    /v1/projects/{projectId}/audit-events
```

## Event model

- `test-run.requested`
- `test-run.queued`
- `test-run.started`
- `test-step.completed`
- `test-run.completed`
- `test-run.failed`
- `test-run.canceled`
- `api-definition.imported`
- `api-definition.breaking-change-detected`
- `ai-proposal.created`
- `ai-proposal.accepted`

Events require unique IDs, tenant context, aggregate version, event time, producer, correlation ID, and schema version.

## Test-definition contract

A test definition must include identity, version, environment references, ordered steps, requests, assertions, variable extraction, timeout policy, retry policy, and stop-on-failure behavior.

## Error model

```json
{
  "type": "https://docs.example.com/problems/forbidden",
  "title": "Forbidden",
  "status": 403,
  "detail": "The caller cannot access this project.",
  "correlationId": "..."
}
```

## API specification starter

See `docs/05-api-spec/openapi-platform-starter.yaml`.
