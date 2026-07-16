# Milestone 5 security, evidence, retention, and compliance controls

## Security architecture

The control plane stores `secret://` references and metadata only. A provider adapter resolves a reference only inside an authorized execution context after tenant, project, run, lifecycle, role, and service-account assignment checks. Vault, AWS Secrets Manager, Azure Key Vault, Google Secret Manager, and the local development provider implement one interface. External adapters use provider-native identity; credential material must itself be supplied by workload identity or a credential reference.

The execution snapshot derives secret references from `{ "secretRef": "..." }` fields. Independently supplied secret lists are ignored. Queue messages and Kubernetes Job specifications contain signed snapshots and references, not resolved values. Customer-hosted runners resolve from their environment inside the runner boundary. A production Kubernetes installation must use workload identity/provider injection so the worker resolves references in memory. Resolved bytes are never persisted, returned by an inventory API, or included in logs.

The central masking engine recursively redacts authentication headers, cookies, JWTs, OAuth tokens, API keys, passwords, private keys, certificates, connection strings, sensitive keys, and tenant patterns. It is used for logs, traces, worker results, audit metadata, evidence artifacts, errors, and future AI context. A masking exception fails closed to `[MASKING_FAILED_CLOSED]`.

## Authorization matrix

| Role | Secret metadata | Create/update | Use | Rotate/revoke/delete | Access history | Evidence | Retention | Legal hold | Compliance report |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Organization Owner | yes | yes | yes | yes | yes | all | manage | manage | yes |
| Organization Administrator | yes | yes | yes | yes | yes | all | manage | manage | yes |
| Project Administrator | project | project | project | project | project | all in project | project | no | project |
| Test Architect | project | no | project | no | no | read/generate | read | no | no |
| Test Engineer | project | no | project | no | no | read | read | no | no |
| Developer | project | no | no | no | no | read | read | no | no |
| Viewer | project | no | no | no | no | read | read | no | no |
| Auditor | metadata | no | no | no | yes | read/download | read | no | no |
| CI/CD Service Account | project | no | explicitly assigned only | no | no | read | no | no | no |

Organization and project identifiers come from verified authentication context and owned-resource lookups. Foreign-tenant identifiers return 404 where disclosure would enumerate a resource. Force deletion and legal holds require organization administration.

## Audit integrity

Each append-only event contains actor, tenant, project, category, action, request and correlation identifiers, policy decision, result, reason, value hashes, masked metadata, the preceding event hash, and its own SHA-256 integrity hash. A PostgreSQL advisory transaction lock serializes each tenant chain. Verification recomputes every event and checks links. Sealed batches record the range, count, root digest, signing key identifier, optional HMAC signature, and archive URI; count checks expose missing events.

Tamper evidence detects modification and deletion; it does not make a mutable PostgreSQL administrator unable to change data. Strong immutability requires exported sealed batches in object-lock/WORM storage, independently retained signing keys, and external monitoring of verification results.

## Evidence format

`aqp-evidence/v1` is a JSON manifest plus masked JSON artifacts. The manifest records run, tenant, project, generation time, worker runtime/image, media type, byte size, and SHA-256 digest for every artifact. The bundle digest hashes the canonical manifest and may be HMAC signed. Artifacts include the immutable snapshot, status timeline, attempts, result, execution policy, and initiating identity. Verification checks the manifest digest, every artifact, and the configured signature. Downloads are audited.

## Retention precedence

1. Active legal hold or preservation request: preserve, regardless of all policies.
2. Explicit resource assignment.
3. Highest-priority project policy.
4. Highest-priority organization policy.
5. Platform default: retain; no implicit deletion.

Evaluation creates durable retention jobs. Deletion retries on failure and a successful operation emits a certificate containing only a hash of the deleted identifier, method, result, manifest, and digest. Audit records are excluded from automatic deletion in this milestone. Object artifacts require provider lifecycle policies; the certificate records the requested method but cannot prove a third-party provider physically erased every backup.

## Compliance-control model

The seed catalog maps platform evidence to SOC 2, ISO 27001, GDPR, CCPA/CPRA, DPDP Act, HIPAA, and PCI DSS controls. Reports cover user access, role changes, secret access, test history, API security testing, masking validation, retention, runners, policy violations, audit integrity, and evidence integrity. Every report states that mappings provide evidence support only and do not certify compliance or provide legal advice.

Privacy test templates cover access, correction, erasure, consent retrieval/withdrawal/propagation, retention, minimization, masking, purpose limitation, and unauthorized exposure. They are reusable tests, not legal determinations.

## AI privacy gate

Before any model call, resolved secrets and authentication data are removed, prohibited fields are dropped, the tenant external-AI policy is enforced, and model route, region, prompt version, and policy decision are recorded. `EXTERNAL_AI_ENABLED=false` denies the call. `AI_MODEL_ROUTE` and `AI_MODEL_REGION` prepare private and regional routing. Only approved prompt/response metadata may be persisted.

## Metrics and alerts

Prometheus metrics cover expired secrets, overdue rotations, masking events/failures, audit-integrity failures, retention backlog, and active legal holds, alongside execution metrics. Alert when a provider is unavailable, resolution failures spike, high-risk rotation is overdue, masking fails, audit verification fails, an evidence signature fails, retention backlog grows, an evidence download is denied, or a legal hold cannot be enforced.

## Data flow

1. An administrator creates a value in the external provider and registers its scoped reference.
2. A test definition uses `{secretRef}` and an authorized principal queues a run.
3. The control plane verifies ownership, lifecycle, and assignment and snapshots only the reference.
4. The authorized execution environment resolves the minimum required references into memory.
5. The worker executes, destroys its in-memory values, and returns masked output.
6. The platform persists chained audit events and can generate a signed, masked evidence bundle.
7. Retention evaluation preserves held data or queues expiry and creates a deletion certificate.

## Known boundaries

- Cloud adapters define the provider protocol, but production authentication must be configured with each cloud's workload identity; no credentials are shipped.
- HMAC signing is implemented. An asymmetric KMS signing adapter and RFC 3161 trusted timestamping remain future work.
- Evidence download is JSON; streaming ZIP/object storage is a scale follow-up.
- Retention automatically evaluates test runs in this milestone. Other resource types have models and policy contracts but need dedicated deletion adapters.
- The UI is a governance overview; advanced filtering, rotation workflows, and visual artifact diffing are follow-ups.
