# AI Governance

- Record model, prompt version, retrieval sources, output schema, token usage, and reviewer action.
- Redact secrets and sensitive values before external model calls.
- Use structured output with deterministic schema validation.
- Evaluate correctness, coverage, unsafe actions, data leakage, and hallucination.
- Maintain mock providers for CI and offline operation.
- Require explicit acceptance before generated tests become executable assets.

## Implemented Milestone 6 controls

- `AiGateway` is the sole provider boundary and fails closed without an effective policy and approved route.
- External AI and fallback default to disabled; the seed enables only a deterministic local mock.
- Provider/model/region/classification/private-route allowlists, user/project/organization quotas, cost ceilings, circuit breakers, bounded retries, and value-free metrics are enforced centrally.
- Prompt templates are immutable versions and only active after a passing evaluation status.
- Retrieval filters tenant/project/lifecycle/classification before pgvector scoring and marks retrieved content untrusted.
- Test output must pass deterministic schema and safety validation before entering human review.
- Review, elevated approval, and publish are separate RBAC permissions; publishing never starts execution.
- Feedback is not online training data. Content retention defaults to zero while request/response hashes and usage metadata remain auditable.

See `source/docs/AI_ARCHITECTURE.md`, `PROMPT_MANAGEMENT.md`, `AI_EVALUATION.md`, and ADR-017 through ADR-026.
