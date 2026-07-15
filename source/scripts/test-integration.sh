#!/usr/bin/env bash
# Run the integration suite against dedicated, throwaway Postgres + Redis so the
# result is deterministic regardless of whether the dev stack is running.
# Usage: npm run test:integration:isolated
set -euo pipefail
cd "$(dirname "$0")/.."

# Isolated infra (see docker-compose.test.yml) — distinct ports from the dev stack.
export DATABASE_URL="postgresql://apitest:apitest@localhost:55433/apitest"
export REDIS_URL="redis://localhost:6380"
export RUN_DATABASE_INTEGRATION=1

echo "==> Starting isolated test Postgres (:55433) and Redis (:6380)"
docker compose -f docker-compose.test.yml up -d --wait

echo "==> Applying migrations to the isolated test database"
npm run --silent db:migrate -w @aqp/api

echo "==> Seeding reference data (AI prompts, plans, engines, identities — no ONLINE worker)"
npm run --silent db:seed -w @aqp/api

echo "==> Running integration suite against isolated infra"
npm run --silent test:integration -w @aqp/api

# Leave the containers running for fast repeat runs. The test DB is ephemeral
# (tmpfs) and the suite cleans up its own orgs, so runs stay deterministic.
# To reclaim resources: docker compose -f docker-compose.test.yml down
