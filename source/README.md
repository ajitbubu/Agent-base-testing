# API Quality Platform Starter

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
- In-memory MVP repository with PostgreSQL-ready schema
- Docker Compose for PostgreSQL and Redis
- Provider-ready AI abstraction using a safe mock provider by default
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
npm run dev
```

Open:

- Web: http://localhost:3000
- API health: http://localhost:4000/health
- Worker health: http://localhost:4100/health

The starter uses in-memory storage, so PostgreSQL and Redis are not required for the first run.

## Demonstration flow

1. Open the web application.
2. Review the generated sample project.
3. Change the target URL or sample test.
4. Execute the test.
5. Inspect step-level assertions and response metadata.

The default test uses `https://jsonplaceholder.typicode.com/todos/1`. Internet access is required for that example. Replace it with an internal development endpoint when necessary.

## Production evolution

See `docs/ARCHITECTURE.md`, `docs/BUILD_PLAN.md`, and `docs/CODEX_GUIDE.md`.

## Security note

The AI provider defaults to `mock`. Do not commit `.env` files or API keys. Implement Vault or a cloud secret manager before handling production credentials.
