# Volume 2 - Technical Product Requirements Document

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
