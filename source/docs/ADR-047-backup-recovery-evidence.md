# ADR-047: Backup and recovery evidence

Status: Accepted

Treat backup completion as insufficient until checksum and isolated restore verification succeed. Recovery exercises persist steps, targets, observed RPO/RTO, evidence, and gaps. PostgreSQL is the durable queue source; failover reconstructs non-terminal jobs without copying leases.
