# Volume 2 - Technical Product Requirements Document

## Milestone 7: multi-engine quality requirements

The product supports versioned REST functional, contract, safe security, performance, GraphQL, Kafka/RabbitMQ, and read-only PostgreSQL validation engines. Every domain uses durable execution, tenant authorization, secret references, isolated workers, normalized evidence, immutable snapshots, audit, retention, and quality gates. Production engine/plugin admission is deny-by-default and supply-chain gated.

## Objective

Deliver an enterprise API quality platform that manages API inventory, tests, environments, execution, evidence, reporting, AI assistance, governance, and CI/CD integration.

## Scope

### MVP

- OIDC authentication
- Organization and project management
- OpenAPI 3.x import
- REST request and assertion builder
- Environments and secret references
- Test suites and manual execution
- Immutable execution results
- JUnit/JSON/HTML export
- CLI/CI invocation
- Mock AI provider and provider interface

### Post-MVP

- GraphQL, gRPC, SOAP, WebSocket, Kafka, and database validation
- Contract, security, load, and synthetic monitoring workers
- Customer-hosted agent
- Private deployment and data residency
- AI failure analysis, coverage analysis, and change-impact recommendations

## Functional requirements

| ID | Requirement | Priority |
|---|---|---|
| FR-001 | Import OpenAPI 3.x documents and inventory operations | Must |
| FR-002 | Create versioned declarative test cases and suites | Must |
| FR-003 | Resolve variables with deterministic precedence | Must |
| FR-004 | Execute REST tests in isolated workers | Must |
| FR-005 | Evaluate status, schema, JSONPath, header, and latency assertions | Must |
| FR-006 | Store immutable execution snapshots and evidence | Must |
| FR-007 | Trigger suites from UI, CLI, schedule, webhook, and CI | Must |
| FR-008 | Enforce organization/project RBAC | Must |
| FR-009 | Reference secrets without exposing plaintext | Must |
| FR-010 | Generate AI-assisted test proposals with approval | Should |
| FR-011 | Produce failure classification and remediation suggestions | Should |
| FR-012 | Export reports and quality-gate results | Must |
| FR-013 | Support customer-hosted outbound-only runners | Should |
| FR-014 | Maintain append-only audit history | Must |
| FR-015 | Resolve only scoped external-provider secret references during authorized execution | Must |
| FR-016 | Mask sensitive data across telemetry, results, evidence, support, and AI boundaries | Must |
| FR-017 | Generate tamper-evident audit chains and verifiable evidence bundles | Must |
| FR-018 | Enforce retention precedence and legal-hold preservation | Must |
| FR-019 | Map evidence to compliance controls without claiming certification | Must |

## Milestone 5 acceptance criteria

- Secret values have no PostgreSQL column and never enter Redis or Kubernetes Job specifications.
- Secret access is execution-scoped, tenant checked, lifecycle checked, service-account assigned, and value-free audited.
- Modified or missing sealed audit events and corrupted evidence artifacts fail verification.
- Legal holds prevent expiry and deletion; completed deletion produces a hashed certificate.
- SOC 2, ISO 27001, GDPR, CCPA/CPRA, DPDP, HIPAA, and PCI DSS mappings include a non-certification disclaimer.
- External AI can be disabled and receives only policy-approved, masked context.

## Milestone 6 acceptance criteria

- All model traffic uses the centralized gateway; external AI, fallback, and content retention are disabled by default.
- Provider credentials are secret references, tenant policies constrain model/provider/region/classification/private routing, and missing routes fail closed.
- Durable generation returns `202`; only deterministically valid candidates enter review; no AI action executes or publishes a test automatically.
- Review, elevated approval, and publication use separate least-privilege permissions and immutable candidate/test versions.
- Retrieval filters organization, project, active lifecycle, and classification before similarity ranking.
- Failure/root-cause output links evidence and distinguishes confidence, assumptions, recommendations, and facts.
- Prompt injection, secret material, quota denial, invalid output, cross-tenant access, review workflow, retrieval isolation, and evaluation gates are regression tested.
- Prompt/model/provider/usage/cost/safety decisions and reviewer actions are auditable without logging credentials or unredacted sensitive content.

## Non-functional requirements

- Availability: 99.9% monthly for control plane; enterprise tier may target 99.95%.
- Performance: P95 control-plane read requests under 500 ms at normal load.
- Scale: horizontally scale stateless services and execution workers independently.
- Security: TLS 1.2+, encryption at rest, least privilege, secret masking, tenant isolation.
- Durability: test-run metadata stored transactionally; evidence checksummed in object storage.
- Recovery: target RPO <= 15 minutes and RTO <= 60 minutes for standard enterprise tier.
- Accessibility: WCAG 2.2 AA for primary workflows.
- Auditability: security-relevant events must be searchable and exportable.

## Key user journey

1. Authenticate.
2. Create or select an organization and project.
3. Import OpenAPI.
4. Review API catalog.
5. Generate or manually create tests.
6. Configure environment and secret references.
7. Execute a suite.
8. Review results and AI-assisted diagnosis.
9. publish a quality gate to CI/CD.
10. Track coverage, trends, and audit evidence.

## Acceptance criteria for MVP

- A user can complete the journey above without editing source code.
- Cross-tenant access attempts are rejected and covered by tests.
- Worker failures do not corrupt control-plane state.
- Secret values are never returned by product APIs or written to logs.
- Test-run snapshots reproduce the exact definition and environment references used.
# Milestone 8 production requirements

The platform shall operate regional cells with an explicit tenant home region, permitted/prohibited processing locations, active-passive recovery, residency-aware execution and AI routing, provider-neutral subscriptions, central entitlements, idempotent metering, signed billing webhooks, offline licensing, separate platform administration, time-bound support and break-glass access, configurable SLO/error budgets, capacity and cost controls, staged releases, incident management, verified backups, and evidenced customer onboarding/offboarding. These are product capabilities and readiness controls; availability targets are not contractual SLA or certification claims until supported by production evidence and approved contracts.
