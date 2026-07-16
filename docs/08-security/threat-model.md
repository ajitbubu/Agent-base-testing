# Threat Model

## Milestone 7 multi-engine threats

| Threat | Primary controls |
|---|---|
| Replaced engine image | Immutable digest, signature metadata, scan, approval, revocation, tenant allowlist |
| Cross-tenant result injection | Tenant from verified token and leased run; worker tenant fields ignored; scoped services |
| Unauthorized security/load testing | Explicit target/environment, production deny-by-default, quotas and hard caps, audit |
| Broker/database credential disclosure | Secret references only, masked responses and logs |
| SQL mutation/exhaustion | SELECT templates, static deny rules, read-only adapter, timeout and row cap |
| Plugin escalation | Isolation, no platform DB, declared capabilities, egress/resources, signed scanned image |
| PostgreSQL metric exhaustion | Raw performance samples external; summaries and references only |

Residual risk includes incomplete semantic SQL parsing, passive initial security coverage, and signature metadata awaiting a production attestation verifier.

Primary threats: SSRF through target URLs, malicious scripts, credential leakage, cross-tenant access, oversized responses, denial of service, queue poisoning, artifact tampering, prompt injection, and supply-chain compromise.

Required controls: URL allow/deny policies, network isolation, safe expression language, no arbitrary host execution, bounded payloads/timeouts, signed messages, tenant authorization, evidence checksums, image signing, SBOM, secret masking, and security regression tests.
# Milestone 2 identity and tenant controls

- **Spoofed identity/tenant headers:** the API does not consume `userId` or `organizationId` headers or body values; verified OIDC/development claims plus persisted memberships establish context.
- **Broken object-level authorization:** services guard permissions and tenant repositories constrain projects, API definitions, tests, versions, and runs. Cross-tenant identifiers resolve as 404.
- **Credential database disclosure:** service tokens are high-entropy opaque values stored only as SHA-256 hashes, with expiry, revocation, prefix, creator, IP, user agent, and last-used metadata.
- **Token theft:** bearer tokens must use TLS, short expiry, memory-only client storage, and redacted logging. Browser production use should add a BFF with Secure/HttpOnly/SameSite cookies, CSRF controls, and refresh rotation.
- **Development bypass in production:** startup rejects development authentication whenever `NODE_ENV=production`.
- **Key/algorithm confusion:** OIDC accepts only RS256 and selects a signing-use JWKS key by `kid`; local tokens accept only HS256.
- **Residual risks:** automated OIDC provisioning/deprovisioning, JWKS discovery/rotation hardening, immutable audit export, rate limiting, session BFF, and PostgreSQL row-level security are not yet implemented.

# Milestone 3 durable execution controls

- Redis messages contain only opaque job IDs; immutable snapshots, tenant context, actor identity, variables, and secret references remain in PostgreSQL.
- Plaintext values under credential-like variable names are rejected. Workers receive only the selected test snapshot, runtime variables, reference identifiers, deadline, attempt, and execution type—never RBAC or unrelated tenant data.
- The controller derives organization/project ownership from the leased database run and ignores worker tenant claims. Late results cannot overwrite canceled runs.
- Internal worker registration, heartbeat, and progress routes require a shared controller credential in production. Network policy and workload identity should replace the shared secret in a later deployment milestone.
- Tenant quotas limit concurrent and daily execution creation. Idempotency is unique per organization.
- Lease expiration recovers abandoned work; bounded retries terminate in a durable dead-letter record.
- Remaining risks include SSRF/egress policy for target requests, per-tenant weighted scheduling, encrypted secret resolution, artifact size limits, signed worker identity, and distributed tracing export.

# Milestone 4 execution isolation and customer runners

- Every controller-driven attempt is a restricted Kubernetes Job or hardened one-shot local Docker container; production worker images must be digest-pinned.
- Execution namespaces enforce Restricted Pod Security, default-deny networking, ResourceQuota, LimitRange, restricted RBAC, and tokenless worker service accounts.
- Effective egress and worker image digest are immutable snapshot fields. Restricted production rejects wildcard internet routes.
- Customer runners use outbound-only TLS, single-use registration, hashed expiring credentials, encrypted local configuration, signed envelopes, capabilities, target scopes, concurrency limits, heartbeat compatibility, rotation, revocation, and audit events.
- Results and artifacts are tenant-checked and digest-verified. Artifact uploads require explicit redaction and size limits; metadata never includes artifact content.
- See `source/docs/RUNNER_THREAT_MODEL.md`, `source/docs/EXECUTION_SANDBOX_THREAT_MODEL.md`, and `source/docs/SUPPLY_CHAIN.md` for detailed residual risks and release controls.

# Milestone 5 secrets, privacy, evidence, and retention

- **Secret persistence/exfiltration:** the schema has reference and provider-metadata fields but no value field. Redis and Kubernetes jobs carry references only. Resolution requires a valid owned run and occurs in the execution boundary. Results, telemetry, evidence, support material, and AI context pass through centralized masking.
- **Unauthorized provider use:** organization/project ownership, lifecycle, RBAC, execution purpose, and explicit CI service-account assignment are checked before use. Foreign-tenant references return 404.
- **Audit modification/deletion:** canonical SHA-256 event chains expose changes; signed batch range/count manifests expose missing sealed records. PostgreSQL chaining is not immutable against a fully privileged administrator, so production requires separated signing authority and object-lock archives.
- **Evidence substitution:** manifests hash each artifact and the bundle, optionally sign the bundle digest, and audit downloads. A signature proves integrity relative to the key, not correctness or regulatory certification.
- **Destructive retention:** legal holds always override assignments and policies; deletion is durable/retryable and produces a value-free certificate. Audit data is excluded from automatic deletion.
- **Privacy/AI leakage:** classifications and tenant AI policy remove prohibited classes, resolved secrets, and authentication data before routing. Customers can disable external AI and select private/regional routes.
- **Abuse cases tested:** cross-tenant enumeration, revoked/expired secret use, unassigned service account, provider outage, plaintext persistence, masking bypass, event mutation/deletion, artifact corruption, unauthorized evidence access, legal-hold override, and unsupported compliance claims.
- **Residual risks:** cloud workload identity configuration, asymmetric KMS signatures, external trusted timestamps, WORM archive automation, all-resource deletion adapters, and advanced UI workflows remain production-readiness items.

# Milestone 6 AI-native quality intelligence

- **Cross-tenant retrieval:** organization, project, active status, and allowed classification filter the candidate set before pgvector scoring. Tenant IDs in prompts/provider output are untrusted. Foreign IDs resolve as 404.
- **Prompt injection:** specifications, evidence, results, and retrieved chunks are untrusted data. Known injection patterns block before provider invocation; prompts instruct models not to follow delimited content. Structured validation remains authoritative even after a model response.
- **Secret/data exfiltration:** the centralized gateway minimizes and masks input, blocks secret patterns and prohibited classifications, and records only hashes/usage by default. Provider credentials are references. External AI and fallback are off by default.
- **Unsafe generation:** candidates cannot execute or publish automatically. Unsupported assertions, prohibited hosts, mismatched operations, malformed definitions, and unapproved destructive actions are rejected. High risk requires elevated approval.
- **Model/provider compromise:** tenant allowlists, capabilities, region/private constraints, health checks, bounded retries, circuit breaking, output limits, and evaluation gates constrain routes. Missing approved routes fail closed.
- **Cost denial of service:** organization, project, and actor token quotas plus organization cost ceilings are checked before calls. Idempotent durable jobs avoid duplicate generation.
- **Hallucinated intelligence:** coverage and schema diff start deterministically. Classifications and hypotheses retain confidence, evidence references, assumptions, and advisory disclaimers.
- **Training leakage:** feedback is not used for online training. Offline reuse requires explicit tenant approval, minimization, classification, versioning, and evaluation.
- **Residual risks:** advanced semantic injection detection, provider-side deletion verification, automated reconciliation of abandoned model calls, calibrated large-scale benchmarks, asymmetric audit signing, and PostgreSQL RLS remain readiness work.
# Milestone 8 production-plane threats

| Threat | Control |
|---|---|
| Cross-region processing violates residency | Token-derived organization, persisted home/permitted/prohibited regions, pre-execution routing check, health-aware fail-closed behavior, audited migrations |
| Project role reaches global administration or billing | Separate platform role assignments and Kubernetes admin API plane; project roles grant no platform permission |
| Support engineer browses a tenant without consent | Ticketed, customer-then-platform approval, explicit scopes, expiry, recording metadata, immediate customer termination |
| Emergency access becomes permanent | Incident binding, MFA assertion, two distinct approvals, maximum duration, alerts, revocation, mandatory review |
| Billing webhook forgery or replay | Raw-body HMAC verification, provider event ID uniqueness, content hash comparison, idempotent processing, isolated billing role |
| Meter manipulation or duplicate charging | Immutable records, tenant+meter+idempotency uniqueness, reproducible aggregates, additive approved corrections |
| Feature rollout causes outage | Stable cohorts, owner/expiry/reason, canary stages, global kill switches, SLO burn-rate release freeze |
| Backup exists but cannot restore | Encrypted checksum inventory plus isolated restore verification and recorded recovery exercises |
| Failover loses or duplicates executions | PostgreSQL source of truth, idempotency keys, abandon leases, reconstruct non-terminal jobs, do not copy queue leases |
| Offline license tampering | Ed25519 signatures, public-key verification, bounded validity/grace/version/capacity, revocation record |
| Admin action leaks customer or payment data | Minimal metadata, no payment instruments, no decrypted secrets, audit correlation, log masking, least-privilege fields |
| Status page exposes tenant impact or subscriber PII | Public/private query separation, tenant-bound private view, opaque provider contact references, verified subscribers, content references rather than contact values |
| Large billing correction is self-approved | Thresholded pending state, independent approver check, additive idempotent usage record, billing event evidence |
| Region cutover outruns replication or skips recovery checks | Independent approval, target health and lag limit, residency/backup/audit/queue/runner/secret checks, mandatory rollback reference |
| License renewal leaves two usable identities | Replacement key identifier, new signature, previous record revoked with replacement reference, offline revocation import |
| Offboarding deletes held data or claims unverifiable deletion | Legal-hold stop, retention wait, explicit destructive confirmation, provider evidence reference, credential verification, checksummed deletion certificate |
| Temporary privileged access survives expiry | Scheduled support and break-glass expiration, immediate revoke endpoints, incident control to suspend all support access |

Residual risks requiring deployment-specific treatment include cloud control-plane compromise, traffic-manager authorization, cross-region database and object replication guarantees, payment-provider behavior, customer-runner network trust, privileged session recording storage, key custody, DDoS capacity, and jurisdiction-specific privacy obligations. Independent penetration testing and recovery exercises are launch prerequisites; this threat model is not a certification.
