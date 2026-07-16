# Production Readiness Checklist

This is an evidence gate, not a claim of production certification. Each item needs an owner, dated evidence link, reviewer, expiry/retest date, and accepted residual risk.

Status values are `REPOSITORY_VERIFIED`, `ENVIRONMENT_EVIDENCE_REQUIRED`, `RISK_ACCEPTED_WITH_EXPIRY`, and `BLOCKED`. No unchecked item may be inferred complete from code presence. The launch record in `source/docs/COMMERCIAL_LAUNCH_ACCEPTANCE.md` must name the release, environment, regions, owner, reviewer, evidence URI, review date, retest date, and exception for every row.

Repository automation can verify schema deployment, safe seed data, static checks, unit/integration/security/queue tests, local restore, chart rendering, policy manifests, API contract parsing, and production compilation. Managed-cloud recovery, traffic failover, real OIDC MFA, provider delivery/payment behavior, WAF/DDoS, key custody, external penetration tests, on-call response, contractual/tax/privacy review, and executive approval are `ENVIRONMENT_EVIDENCE_REQUIRED` until attached.

- [ ] Product and service ownership: service catalog has tier, owner, SLO, dependencies, runbook, dashboard, alerts, escalation, capacity, recovery, classification, and retention.
- [ ] Architecture and tenancy: tenant-isolation and cross-region routing tests pass; data flow and ownership maps are current.
- [ ] Identity and administration: production OIDC, MFA for privileged access, separated admin plane, support approval, and break-glass exercise are verified.
- [ ] Data protection and privacy: classification, minimization, regional policy, retention, legal hold, export/deletion workflows, and encryption evidence are approved.
- [ ] Secrets and keys: provider integrations, rotation, recovery, certificate expiry, signing keys, and log redaction are tested; no plaintext secret backup exists.
- [ ] Execution safety: worker isolation, egress, target authorization, quotas, timeouts, cancellation, retry/dead-letter, and customer-runner controls pass.
- [ ] Multi-region and DR: replication, backups, isolated restore, traffic switch, queue reconstruction, failback, and observed RPO/RTO are recorded.
- [ ] Reliability: SLO measurements, error budgets, multi-window burn alerts, synthetic probes, readiness/liveness, and dependency failure tests are active.
- [ ] Capacity and performance: forecasts cover every critical resource; autoscaling upper bounds, load tests, saturation thresholds, and growth review are approved.
- [ ] Observability: golden signals, region/tenant impact, trace continuity, dashboards, alert routing, log retention, and sensitive-data filtering are verified.
- [ ] Security: penetration-test readiness, vulnerability and dependency scans, SBOM, image signatures, supply-chain policy, WAF/DDoS/rate limits, PAM, and baselines pass.
- [ ] Billing and licensing: entitlements, idempotent metering, signed/replay-safe webhooks, reconciliation, corrections, invoice isolation, and offline validation pass.
- [ ] Release and migration safety: SemVer, canary, rollback, compatibility, expand-contract migrations, deprecation, and customer notices are rehearsed.
- [ ] Incident and status operations: SEV workflow, commander/comms, kill switches, maintenance, status publication, postmortem, and action tracking are exercised.
- [ ] Compliance evidence: audit integrity, access reviews, change evidence, policy mappings, and control-test results are available without claiming certification.
- [ ] Customer lifecycle: onboarding, blocked states, support, privacy requests, offboarding, credential revocation, legal-hold blocking, and deletion evidence pass.
- [ ] Launch approval: known limitations, risk acceptance, on-call coverage, support model, rollback authority, launch window, and executive/security sign-off are recorded.
