# ADR-038: Active-passive regional deployment

Status: Accepted

Use independently deployable regional cells with one active control-plane home region per tenant and a tested passive recovery target. Active-active is deferred until multi-writer conflict resolution and global idempotency are proven. This reduces consistency and residency risk while retaining a clear failover path.
