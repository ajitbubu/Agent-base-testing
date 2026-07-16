# ADR-004: Redis notification queue with PostgreSQL job leases

Status: Accepted

## Decision

PostgreSQL is the durable execution source of truth. Creating a run atomically inserts its immutable snapshot, job, and initial event. Redis stores only deduplicated job identifiers and acts as a low-latency notification queue. The controller reconciles ready database jobs into Redis, so Redis loss or restart does not lose work.

Controllers claim jobs with a conditional update and a time-limited lease. Attempts are unique by run and attempt number. Expired leases are recovered into exponential backoff or dead-lettered after the configured maximum. Results are accepted only for the database-owned run selected from the lease; worker-supplied tenant identifiers are neither requested nor trusted.

## Consequences

This design preserves simple local operations and supports restart recovery without placing snapshots, credentials, permissions, or secrets in Redis. PostgreSQL write availability is required for progress. Horizontal controller scale is supported by conditional claims, though leaderless reconciliation can produce harmless duplicate Redis notifications.
