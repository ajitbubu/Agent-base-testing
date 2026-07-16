# ADR-006: Execution namespace strategy

Status: Accepted

Shared pools use a dedicated `aqp-executions` namespace with Restricted Pod Security admission. Tenant pools may select a tenant-dedicated namespace where contractual or regulatory isolation requires it. Customer-hosted pools use namespaces controlled by the customer runner. Every execution namespace receives a default-deny NetworkPolicy, restricted service account, ResourceQuota, and LimitRange. Namespace names are persisted on execution pools and may not be supplied by execution requests.
