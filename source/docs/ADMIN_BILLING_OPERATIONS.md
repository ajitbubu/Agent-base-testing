# Administration, Entitlements, Metering, Billing, and Licensing

Plans (`Community`, `Professional`, `Enterprise`) are configuration records. Authorization never checks a plan name. Effective entitlements merge the active plan with unexpired, approved tenant overrides. Limits cover users, projects, API operations, executions, concurrency, retention, AI, security/performance engines, private runners, regions, SSO, audit export, plugins, and premium engines.

Usage is written as immutable, idempotent records. A meter key, organization, idempotency key, quantity, source, dimensions, and occurrence time make recalculation reproducible. Reconciliation reads only the selected tenant, meter, and half-open period, sorts the immutable sources deterministically, and upserts an aggregate containing quantity, source count, and checksum. Corrections are additive billing events or approved credits; source usage is not silently rewritten. Corrections above the configured threshold stay pending until a different billing operator approves them.

The billing provider boundary supports manual enterprise invoicing, a normalized Stripe event adapter, and future marketplace adapters. Provider webhooks require an HMAC signature, stable event identifier, content hash, replay detection, idempotent processing, lifecycle state updates, reconciliation, and an isolated platform role. Trials, contracts, discounts, tax metadata, purchase orders, renewals, suspension policy, invoices, credits, and payment state are metadata only. The platform never stores card numbers, bank credentials, or raw payment instruments.

Offline licenses use Ed25519 signatures and contain organization, edition, features, issue/start/expiry dates, grace, user/runner bounds, and compatible versions. Validation requires only the public key. Checksummed revocation lists can be imported without network connectivity. Renewal issues a new signed license and revokes the replaced record; disconnected installations continue through the signed grace period.

Support access is never ambient impersonation. Customer approval precedes platform approval, sessions are scope- and time-bound, and recording metadata and audit correlation are mandatory. Emergency break-glass is reserved for an active incident and requires MFA plus independent approval.

Recommended separation of duties:

| Action | Required role |
|---|---|
| Region catalog, global kill switches, license issuance | Platform Administrator |
| Invoices, credits, reconciliation, billing events | Billing Administrator |
| Approved support session | Support Engineer plus customer owner approval |
| Incident actions and emergency controls | Incident Commander |
| Backup evidence and offboarding approval | Compliance Administrator |
| Canary, promotion, rollback | Release Manager |
