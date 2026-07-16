# Incident, Status, Release, and Migration Operations

Incidents use SEV1 through SEV4 with commander, communications lead, timestamps, affected regions and tenants, mitigation, resolution, timeline events, postmortem, and tracked actions. Public status aggregates safe component state; private status can include authenticated tenant impact. Never expose tenant names or security details publicly.

Authorized incident actions include kill switches for AI, security, performance, all execution, a tenant, runner, or provider; regional traffic changes; maintenance mode; credential rotation; and support-session termination. Each action must identify incident, actor, reason, target, previous value, new value, and expiry where applicable.

Releases follow semantic versioning and channels (`preview`, `candidate`, `stable`, `long-term-support`). Promotion is draft to candidate to canary to staged to general availability; skipped and reverse transitions are rejected. Canary and staged rollouts may start only from their immediately preceding state. Active `FREEZE` error budgets stop promotion, while `RESTRICT` budgets stop general availability. Canary health includes SLO burn, error rate, queue latency, migrations, and security telemetry. Rollback is accepted only from canary or staged and marks all running rollout records consistently.

Database changes use expand-contract: add compatible schema, deploy dual-compatible code, backfill with checkpoints, verify, switch readers, then remove only after the compatibility window. Migrations support dry-run, advisory locking, bounded batches, progress audit, and forward recovery. Destructive rollback is not assumed.

API deprecation publishes replacement, notice date, telemetry, last supported version, end-of-support date, and customer communication. Release notes disclose security fixes without exploit detail and call out migration, runner, plugin, and API compatibility.
