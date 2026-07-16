# ADR-029: Tool-neutral contract model

Status: Accepted

Contracts, consumers, providers, interactions, immutable versions, verification results, branches, releases, pending state, and promotions are persisted independently of any vendor tool. OpenAPI compatibility and consumer-driven provider verification share the same evidence model.

Breaking changes have type, severity, location, fingerprint, explanation, and remediation. Release gates consume this evidence without tool coupling.
