# ADR-018: AI provider abstraction

Status: Accepted

Providers implement structured output, text, summary, classification, embeddings, health, cost estimation, supported models, and residency metadata. Adapters cover OpenAI, Azure OpenAI, Anthropic, private OpenAI-compatible, local, and deterministic mock services. Credentials remain secret references. This avoids provider lock-in while preserving one governance boundary.
