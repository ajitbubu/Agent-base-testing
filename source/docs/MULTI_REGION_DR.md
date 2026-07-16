# Multi-Region, Backup, and Disaster Recovery Runbook

## Recovery tiers

| Tier | Examples | Target RPO | Target RTO |
|---|---|---:|---:|
| 0 | Audit event commits and billing webhook identities | 0 minutes after acknowledged commit | 4 hours |
| 1 | Control plane, execution submissions, tenant policy | 15 minutes | 60 minutes |
| 2 | AI, notifications, search, raw performance metrics | 60 minutes | 240 minutes |
| Re-creatable | Workers, controllers, retrieval indexes | Source-of-truth dependent | 60 minutes |

Targets are objectives, not SLA promises. Each exercise records observed RPO/RTO and evidence in `recovery_exercises`.

## Backup scope

- PostgreSQL: encrypted full backups plus point-in-time logs; restore into an isolated account before promotion.
- Object storage: versioning, immutability where required, inventory hashes, and policy-matched replication.
- Redis: append-only persistence for recovery convenience; PostgreSQL remains the durable execution source of truth.
- Configuration: Git, signed release manifests, feature-flag exports, region policies, and provider metadata.
- Secrets: provider-native backup and recovery; never export decrypted values into platform backups.
- Audit: append-only records, signed batches, replicated integrity manifests, and independent verification.
- DNS and traffic: versioned configuration with tested health gates and a manual override.

## Exercise procedure

1. Open an approved exercise with source/target region and targets.
2. Confirm the target is permitted for exercise data and isolate customer traffic.
3. Select a completed, encrypted backup and verify checksum and retention.
4. Restore PostgreSQL and objects into isolated infrastructure.
5. reconstruct queues from non-terminal PostgreSQL jobs; never copy transient leases.
6. validate tenant counts, audit chain, artifacts, entitlements, and regional policy.
7. measure data-loss window and elapsed restore time.
8. exercise DNS/traffic switch and controller/worker recovery using synthetic tenants.
9. fail back only after replication catches up and writes are fenced.
10. complete the exercise through the recovery service; its result is derived from integrity verification and observed RPO/RTO rather than a caller-selected status.
11. attach evidence, gaps, owners, and due dates; destroy the exercise environment.

For local database evidence, run `ALLOW_LOCAL_DR_EXERCISE=true LOCAL_DR_DOCKER_SERVICE=postgres npm run recovery:local-restore -w @aqp/api`. The Docker service selects PostgreSQL client tools that match the local database image; omit it when matching host tools are installed. The exercise uses `pg_dump`, restores into a uniquely named temporary database, verifies public tables and completed Prisma migrations, prints a secret-free result, and force-drops the exercise database. It is a database-restore test only and cannot substitute for managed PITR, object recovery, cross-region failover, or failback evidence.

A full or regional exercise is marked passed only when database restore, object recovery, queue reconstruction, audit integrity, runner reconnection, secret-provider failover, and failback validation are explicitly evidenced and observed RPO/RTO meet the stored objectives. A missing check produces a failed exercise.

Failover is operator-controlled. If a compliant healthy target does not exist, the service remains unavailable instead of processing in a prohibited region.
