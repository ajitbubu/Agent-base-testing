# Execution Queue

Page on oldest-job age, durable-ready divergence, Redis failure, or dead-letter growth. PostgreSQL execution jobs are authoritative. Restore Redis, reconstruct messages only for eligible non-terminal jobs, recover expired leases, and confirm idempotency before resuming consumers. Never manufacture tenant IDs or put plaintext secrets in queue messages.
