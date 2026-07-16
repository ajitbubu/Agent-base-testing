# ADR-026: AI content retention and audit metadata

Status: Accepted

Prompt and response bodies default to zero-day retention. Request/response hashes, tenant scope, actor, use case, route, prompt version, safety decision, redaction counts, token/cost metadata, latency, and validation status remain auditable under platform retention/legal-hold controls. Secrets and authentication data are prohibited regardless of retention configuration.
