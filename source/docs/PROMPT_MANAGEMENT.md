# Prompt Management

Prompts are named templates with immutable versions, owner, intended use, input/output schemas, provider compatibility, safety policy, change summary, and evaluation status. The gateway loads only an active version whose evaluation status is `PASSED`.

Changes require a new version, peer review, safety and quality evaluation, approval, then a single active-version switch. Rollback reactivates the last passing version. Application code must not contain provider-specific production prompts or concatenate raw retrieved content as instructions. Retrieved specifications, logs, results, and user text are delimited as untrusted data.

Required regression cases include valid structured output, malformed output, unsupported assertions, destructive operations, prompt injection, secret material, tenant identifiers supplied as data, classification denial, provider timeout/rate limit, fallback denial, and output-size limits. Prompt evaluation data must contain synthetic or approved non-production content.
