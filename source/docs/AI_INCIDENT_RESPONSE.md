# AI Incident Response

1. Disable the provider or affected project policy and allow requests to fail closed.
2. Revoke or rotate the provider credential reference through the secret-management workflow.
3. Preserve AI request hashes, route metadata, usage records, audit events, prompt version, evaluation evidence, and circuit changes. Do not copy tokens or unredacted content into tickets.
4. Determine affected organizations, projects, classifications, time range, models, and prompt versions using tenant-scoped metadata.
5. If sensitive data may have left an approved boundary, follow the security/privacy notification process and provider deletion procedure.
6. Correct masking, policy, prompt, adapter, or routing behavior; add a regression case; run evaluations; obtain approval; then re-enable.
7. Document decisions, customer communication, and residual risk.

Emergency response never authorizes cross-tenant access or bypassing audit, retention, legal hold, or human review.
