---
name: local-stack
description: Bring up, verify, and troubleshoot the API Quality Platform local dev stack (api/controller/worker/web + Postgres/Redis). Use when asked to run the app locally, restart services, or diagnose why a run is stuck.
---

# Local stack

The 4-service Node monorepo lives in `source/`. This skill is the authoritative runbook for
running and troubleshooting it locally.

## Bring it up

```bash
cd source
docker compose up -d postgres redis                 # Postgres on host port 55432, Redis 6379
set -a; . ./.env; set +a                             # copy from .env.example first if missing
npm install                                          # postinstall generates + syncs Prisma client
npm run db:migrate && npm run db:seed
# Disable the local docker pool so runs route to the HTTP worker (see "stuck runs" below):
(cd apps/api && node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.executionPool.updateMany({where:{id:'pool-local-demo'},data:{enabled:false}}).then(r=>{console.log('pool disabled',r.count);return p.\$disconnect()})")
npm run dev                                          # all four services (background it)
```

## Verify health

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:4000/health       # api
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:4100/health       # worker
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:4200/health/live  # controller (NOT /health/ready)
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000              # web
npm run --silent auth:dev-token -w @aqp/api -- dev-owner org-demo           # dev JWT (12h)
```

All four should be 200. The web console reads `NEXT_PUBLIC_DEV_AUTH_TOKEN` from `.env` at build.

## Troubleshooting (real gotchas)

- **Runs stuck in `RETRYING`** → the seed re-enabled `pool-local-demo` (LOCAL_DOCKER, `--network=none`).
  Disable it (command above). This recurs after every `db:seed`.
- **`prisma migrate dev` demands a reset** → a committed migration was edited post-apply. Add
  migrations via `migrate diff` → `db execute` → `migrate resolve --applied` (see
  `.claude/rules/testing.md`). Never `migrate reset` a DB with data you want.
- **Controller `/health/ready` hangs** → cosmetic; `queue.depth()` contends with the reconcile loop.
  Use `/health/live`.
- **Controller dies "Cannot find module '@prisma/client/runtime/library.js'"** → the generated client
  didn't sync. Run `npm run db:generate && node apps/api/scripts/sync-prisma-client.mjs`.
- **Port already in use** → a stale `npm run dev` from a prior session. Find it
  (`lsof -nP -iTCP -sTCP:LISTEN | grep -E ':(3000|4000|4100|4200)'`) and kill the tree.

## Companion

See `deploy-config.md` in this folder for the production/Helm deployment notes (a different
target from local dev).
