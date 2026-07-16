# ADR-042: Feature flags and kill switches

Status: Accepted

Use centrally persisted flags with global, tenant, project, region, role, channel, percentage, owner, reason, and expiry targeting. Deterministic hashing provides stable rollout cohorts. A kill switch always disables the feature and takes precedence over assignments.
