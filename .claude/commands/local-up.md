---
description: Bring up the local stack and verify all four services are healthy
---

Bring up and verify the API Quality Platform local stack. Steps:

1. Ensure infra is running: `docker compose up -d postgres redis` from `source/` (Postgres is on
   host port 55432).
2. Load env: `set -a; . ./.env; set +a`. If `.env` is missing, copy from `.env.example` and fill
   the required secrets.
3. If deps aren't installed, `npm install` (its postinstall generates + syncs the Prisma client).
4. `npm run db:migrate && npm run db:seed`, then **disable `pool-local-demo`** so runs route to the
   HTTP worker (see `.claude/rules/testing.md`).
5. Start all services: `npm run dev` (background it).
6. Verify health: `api :4000/health`, `worker :4100/health`, `controller :4200/health/live` (NOT
   /health/ready — it can hang), and `web :3000` all return 200.
7. Print a dev token: `npm run --silent auth:dev-token -w @aqp/api -- dev-owner org-demo`.

Report the health of each service and the token. Full runbook: `.claude/skills/local-stack/SKILL.md`.
