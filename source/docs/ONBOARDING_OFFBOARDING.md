# Customer Onboarding, Privacy, and Offboarding

Onboarding persists `not_started`, `in_progress`, `blocked`, `completed`, or `abandoned`, percentage complete, blocker, owner, and step evidence. The standard 15 steps are organization profile, owner confirmation, region policy, identity provider, membership import, projects, API import, secret provider, execution pool, runner connectivity, AI policy, retention, notifications, sample execution, and production-readiness review.

Organization administrators manage profile, members, SSO, service accounts, region policy, execution pools, runners, providers, retention, audit exports, usage, subscription, onboarding, backups, privacy requests, and offboarding according to permission. Platform administrators use separate region, service-health, tenant, plan, entitlement, feature-flag, provider, incident, maintenance, support, licensing, release, backup, and cost screens.

Privacy operations authenticate the requestor, record legal basis and jurisdiction, locate tenant-scoped data, export or correct with integrity evidence, honor active legal holds, and record approvals and completion. Product controls support operations but do not claim legal compliance or certification.

Offboarding is staged: approve request, stop new work, export data, revoke tokens and runners, preserve audit and legal holds, settle billing, wait the configured retention period, delete tenant data and artifacts by verified jobs, issue a deletion certificate, and retain only permitted evidence. Active legal holds block destructive steps. Re-onboarding creates a new lifecycle; it does not silently resurrect deleted secrets or credentials.
