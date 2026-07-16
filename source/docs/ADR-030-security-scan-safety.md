# ADR-030: Safe security scanning

Status: Accepted

Scans require a project, authorized target, environment, bounded request/concurrency limits, and audit actor. Destructive checks are false. Production scanning is deny-by-default and needs an explicit policy assignment.

The safe-baseline profile performs passive and low-impact checks. Findings map to OWASP API categories. Suppression and risk acceptance require elevated permission, rationale, expiry where applicable, and audit evidence.
