# ADR-035: Plugin SDK and sandbox

Status: Accepted

Plugins declare hooks, capabilities, configuration schema, permissions, network policy, secret-reference needs, resources, digest, signature, and scan state. They run as isolated workloads and never receive platform database access.

Production requires an immutable signed image and passed scan. Tenant/project approvals, capability allowlists, network deny-by-default, resource limits, audit, and revocation apply.
