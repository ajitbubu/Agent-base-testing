# API Quality Platform Starter

Milestone 7 provides versioned REST, contract, safe-security, performance, GraphQL, Kafka/RabbitMQ, and read-only PostgreSQL validation engines behind the durable queue and isolated worker. See `docs/MULTI_ENGINE_ARCHITECTURE.md`, `docs/MULTI_ENGINE_OPERATIONS.md`, `docs/PLUGIN_SDK.md`, and `docs/QUALITY_GATES.md`.

A runnable starter for an enterprise API automation product.

## Included

- Next.js web application
- Express control-plane API
- Isolated worker service
- Declarative JSON test schema
- OpenAPI metadata import
- REST test execution
- Assertions for status, JSON path, header, and response time
- Environment-variable substitution
- PostgreSQL persistence with Prisma migrations
- OIDC-ready authentication, development JWTs, tenant isolation, RBAC, and hashed service tokens
- Durable asynchronous execution using PostgreSQL leases, Redis notifications, a controller service, worker heartbeats, retries, cancellation, SSE, and dead-lettering
- Kubernetes Job-per-attempt isolation, hardened local Docker execution, execution pools, and outbound-only customer-hosted runners
- External secret-provider abstraction, reference-only secret inventory, centralized fail-closed masking, and execution-scoped access history
- Tenant hash-chained audit evidence, signed evidence manifests, legal-hold-aware retention, data classification, and compliance-control mappings
- Docker Compose for PostgreSQL and Redis
- Centralized AI gateway with policy routing, masking, prompt/evaluation versioning, tenant-safe retrieval, cost controls, and a safe mock provider by default
- Example test suite
- CI workflow
- Architecture and Codex continuation guide

## Prerequisites

- Node.js 20+
- npm 10+
- Docker Desktop, optional for PostgreSQL and Redis

## Run locally

```bash
cp .env.example .env
npm install
npm run db:migrate
npm run db:seed
# Use the same DEV_AUTH_SECRET as .env:
DEV_AUTH_SECRET='replace-with-at-least-32-random-characters' npm run auth:dev-token -w @aqp/api -- dev-owner org-demo
# Export the result for curl, or set NEXT_PUBLIC_DEV_AUTH_TOKEN in .env for the local UI.
npm run dev
```

Open:

- Web: http://localhost:3000
- API health: http://localhost:4000/health
- Worker health: http://localhost:4100/health
- Controller readiness: http://localhost:4200/health/ready

PostgreSQL is required. Development authentication is allowed only outside production; startup fails when `AUTH_MODE=development` and `NODE_ENV=production`.

Authenticated request example:

```bash
TOKEN=$(DEV_AUTH_SECRET='replace-with-at-least-32-random-characters' npm run --silent auth:dev-token -w @aqp/api -- dev-owner org-demo)
curl -H "Authorization: Bearer $TOKEN" http://localhost:4000/api/projects
```

For production, set `AUTH_MODE=oidc`, `OIDC_ISSUER`, `OIDC_AUDIENCE`, and optionally `OIDC_JWKS_URI`. Do not put tokens in query strings, logs, source control, or persistent browser storage. Clients should keep access tokens in memory; a future browser BFF should use `Secure`, `HttpOnly`, `SameSite` cookies and CSRF protection. Short token lifetimes and provider-managed refresh-token rotation are recommended.

## Demonstration flow

1. Open the web application.
2. Review the generated sample project.
3. Change the target URL or sample test.
4. Execute the test.
5. Inspect step-level assertions and response metadata.

Execution requests use `POST /api/test-runs` with a required `Idempotency-Key` and return `202 Accepted`. Redis never contains execution payloads; PostgreSQL owns the immutable snapshot and lifecycle. See `docs/EXECUTION_OPERATIONS.md` for enqueue, SSE, metrics, recovery, and queue-dashboard instructions.

Inspect the seeded engine registry and quality gates:

```bash
curl -H "Authorization: Bearer $TOKEN" http://localhost:4000/api/test-engines
curl -H "Authorization: Bearer $TOKEN" 'http://localhost:4000/api/quality-gates?projectId=project-demo'
```

Queue a safe, authorized staging scan using an existing test snapshot:

```bash
curl -X POST http://localhost:4000/api/security/scans \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: local-safe-scan-1' \
  --data '{"projectId":"project-demo","testId":"sample-get-todo","authorizedTarget":"https://example.test","environment":"staging","profile":"safe-baseline"}'
```

Production security and performance execution is disabled until a reviewed engine policy explicitly enables the target/environment. Do not scan or load-test systems without authorization.

Production execution pools use digest-pinned worker images and fail-closed network/resource profiles. Install with the charts under `deploy/helm/`; customer runners also support `deploy/runner/docker-compose.yml` and `deploy/runner/aqp-runner.service`. See the Kubernetes, Docker, air-gapped, and runner operations guides in `docs/`.

## Local secret-reference example

The local provider is development-only and keeps values in memory or process environment. It is rejected when explicitly enabled in production. Create the environment key without printing the value:

```bash
URI='secret://organization/org-demo/project/project-demo/api-token'
LOCAL_KEY="AQP_LOCAL_SECRET_$(node -e 'const {createHash}=require("crypto"); process.stdout.write(createHash("sha256").update(process.argv[1]).digest("hex").slice(0,16).toUpperCase())' "$URI")"
read -s "LOCAL_VALUE?Local secret value: "; echo
export "$LOCAL_KEY=$LOCAL_VALUE"; unset LOCAL_VALUE
```

Start the API from that shell, obtain the development token as shown above, then register metadata:

```bash
curl -X POST http://localhost:4000/api/secrets \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  --data '{"name":"Demo API token","projectId":"project-demo","referenceUri":"secret://organization/org-demo/project/project-demo/api-token"}'
```

The response contains reference metadata only. Runtime resolution has no public HTTP endpoint. Production must configure Vault or a cloud secret manager with workload identity; no real provider credentials are included.

Governance controls are documented in `docs/COMPLIANCE_CONTROLS.md`. The provider outage, audit integrity, evidence verification, and retention/legal-hold runbooks are also under `docs/`.

## Local AI quality flow

The seed enables a deterministic local provider and explicitly disables external AI. No provider credentials are needed. Queue a candidate and poll its durable job:

```bash
curl -X POST http://localhost:4000/api/ai/test-generations \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -H "Idempotency-Key: local-ai-pets-1" \
  --data '{"projectId":"project-demo","sourceType":"operation","operation":{"method":"GET","path":"/pets"}}'
curl -H "Authorization: Bearer $TOKEN" http://localhost:4000/api/ai/test-generations/GENERATION_ID
```

The execution controller consumes queued generation jobs. Valid candidates enter `PENDING_REVIEW`; use the protected review endpoints to approve and publish them. Publishing creates an ordinary immutable test version but never starts a run. External providers are configured through `/api/ai/providers` using a `credentialReference`, never a credential value. See `docs/AI_ARCHITECTURE.md`, `docs/AI_OPERATIONS.md`, and `docs/CUSTOMER_AI_CONFIGURATION.md`.

The default test uses `https://jsonplaceholder.typicode.com/todos/1`. Internet access is required for that example. Replace it with an internal development endpoint when necessary.

## Production evolution

Milestone 8 seeds a local region, enterprise development subscription, centralized entitlements, usage meters, operational kill switches, SLO objectives, service catalog, and a 15-step onboarding checklist. Inspect them with the owner token:

```bash
curl -H "Authorization: Bearer $TOKEN" http://localhost:4000/api/regions
curl -H "Authorization: Bearer $TOKEN" http://localhost:4000/api/organizations/org-demo/region-policy
curl -H "Authorization: Bearer $TOKEN" http://localhost:4000/api/subscription/entitlements
curl -H "Authorization: Bearer $TOKEN" http://localhost:4000/api/onboarding
curl -H "Authorization: Bearer $TOKEN" http://localhost:4000/api/admin/service-health
curl http://localhost:4000/api/status
curl -H "Authorization: Bearer $TOKEN" http://localhost:4000/api/organization-admin
curl -H "Authorization: Bearer $TOKEN" http://localhost:4000/api/admin/overview
```

The seeded owner also has `PLATFORM_ADMIN` only for local development. Never seed platform roles in production. Billing defaults to manual metadata with no payment credentials. To test a provider webhook, configure a development-only `BILLING_<PROVIDER>_WEBHOOK_SECRET` and sign the exact raw JSON body; do not commit it. Offline license creation additionally requires an Ed25519 private key on the isolated admin plane, while normal validation uses only the public key.

Temporary support and break-glass access expires through the scheduled Helm maintenance job. Run the same operation locally with `npm run operations:maintenance -w @aqp/api`. A guarded local PostgreSQL restore exercise creates, validates, and deletes an isolated temporary database:

```bash
ALLOW_LOCAL_DR_EXERCISE=true LOCAL_DR_DOCKER_SERVICE=postgres npm run recovery:local-restore -w @aqp/api
```

This command is rejected in production and never switches traffic. Provider object-storage, cross-region, DNS, secret-manager, and runner recovery still require the environment-specific exercise described in `docs/MULTI_REGION_DR.md`.

See `docs/PRODUCTION_ARCHITECTURE.md`, `docs/MULTI_REGION_DR.md`, `docs/ADMIN_BILLING_OPERATIONS.md`, `docs/SLO_CAPACITY_COST.md`, `docs/STATUS_API_LIFECYCLE.md`, `docs/INCIDENT_RELEASE_OPERATIONS.md`, `docs/ONBOARDING_OFFBOARDING.md`, `docs/COMMERCIAL_LAUNCH_ACCEPTANCE.md`, and `docs/MILESTONE_8_COMPLETION_REPORT.md`.

## Development identities

The seed creates `dev-owner` (Organization Owner), `dev-engineer` (project Test Engineer), `dev-viewer` (project Viewer), and the tokenless `service-ci-demo` account. Service tokens are issued once by an owner/administrator through `POST /api/service-accounts/{id}/tokens`; only their SHA-256 hashes are stored.

## Security note

The API ignores identity/tenant values in bodies and arbitrary headers. Identity and `org_id` come only from a verified bearer token and are checked against database membership. Secret values never belong in PostgreSQL, Redis, snapshots, Kubernetes Job specs, logs, traces, evidence, or AI input. External AI is disabled by default; production requests fail closed without a tenant policy and an approved, healthy route. Do not commit `.env` files, tokens, signing keys, or API keys.
