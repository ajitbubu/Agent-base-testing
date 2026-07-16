# ADR-023: Versioned and evaluation-gated prompts

Status: Accepted

Prompts are data with owner, intended use, schemas, compatibility, safety policy, change summary, and immutable versions. Only an active `PASSED` version may run. Deployment and prompt activation are independent, enabling controlled rollback and audit. Inline production prompt changes are prohibited.
