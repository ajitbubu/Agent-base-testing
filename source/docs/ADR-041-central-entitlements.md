# ADR-041: Central entitlement evaluation

Status: Accepted

Authorization remains RBAC-based and plan-independent. A central service merges active plan entitlements with expiring approved tenant overrides and enforces limits in domain services. This prevents plan names from becoming security roles and supports auditable commercial changes.
