# AI Governance

- Record model, prompt version, retrieval sources, output schema, token usage, and reviewer action.
- Redact secrets and sensitive values before external model calls.
- Use structured output with deterministic schema validation.
- Evaluate correctness, coverage, unsafe actions, data leakage, and hallucination.
- Maintain mock providers for CI and offline operation.
- Require explicit acceptance before generated tests become executable assets.
