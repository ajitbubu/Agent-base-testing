# Detailed Setup and Usage Guide

## 1. Prerequisites

- Node.js 20 or newer
- npm 10 or newer
- Git
- Docker Desktop, optional for PostgreSQL and Redis
- VS Code or another TypeScript-capable editor

## 2. Start the runnable starter

```bash
cd source
cp .env.example .env
npm install
npm run dev
```

Open:

- Web UI: `http://localhost:3000`
- Control-plane health: `http://localhost:4000/health`
- Worker health: `http://localhost:4100/health`

The default test calls JSONPlaceholder. Replace it with a non-production endpoint when operating in a restricted network.

## 3. Run supporting infrastructure

```bash
cd source
docker compose up -d
```

This starts PostgreSQL and Redis. The current starter keeps project data in memory; Volume 6 defines the migration to Prisma/PostgreSQL.

## 4. Product demonstration

1. Open the dashboard.
2. Select the sample test.
3. Run the selected test.
4. Review status, duration, response, and assertion results.
5. Edit `source/packages/test-schema/src/index.js` to change the sample test.
6. Restart the application or implement the persistence milestone.

## 5. Run tests and build

```bash
cd source
npm test
npm run build
```

## 6. Recommended implementation sequence

1. Replace in-memory storage with PostgreSQL and Prisma.
2. Add OIDC authentication and tenant-aware RBAC.
3. Introduce immutable execution snapshots and a durable queue.
4. Run workers as isolated Kubernetes Jobs.
5. Add Vault or a cloud secret manager.
6. Add the customer-hosted execution agent.
7. Add AI generation behind a provider interface and human review.
8. Add contract, security, and performance worker types.
9. Add audit, retention, observability, and disaster recovery controls.
10. Complete production-readiness testing.

## 7. Environment variables

| Variable | Purpose |
|---|---|
| `API_PORT` | Control-plane API port |
| `WORKER_PORT` | Execution worker port |
| `NEXT_PUBLIC_API_URL` | Web application API base URL |
| `WORKER_URL` | Worker service endpoint |
| `DATABASE_URL` | PostgreSQL connection string |
| `REDIS_URL` | Redis connection string |
| `AI_PROVIDER` | `mock` until a real provider is configured |
| `OPENAI_API_KEY` | Optional; never commit or paste into source control |

## 8. Production restrictions

Do not use the starter with production secrets or production customer data until RBAC, tenant isolation, worker sandboxing, secret management, data retention, audit, and threat-model controls are implemented and independently tested.
