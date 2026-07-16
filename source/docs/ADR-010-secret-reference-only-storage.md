# ADR-010: Secret-reference-only storage

Status: Accepted

PostgreSQL, Redis messages, execution snapshots, and Kubernetes Job specifications store scoped `secret://` references, never resolved values. Resolution happens only after run, tenant, project, lifecycle, and principal checks inside the authorized execution environment. This constrains breach impact and makes value access separately auditable. It requires provider availability during execution and prevents replay from a fully self-contained snapshot.
