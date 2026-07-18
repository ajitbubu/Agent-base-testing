# API Quality Platform

A governance-first API testing control plane: autonomous + human-in-the-loop test generation,
execution, and compliance evidence, with tenant isolation and an immutable audit trail.

The application lives in `source/` — a 4-service Node monorepo plus Postgres and Redis.

## Tech stack

- **Runtime:** Node.js (ESM), no TypeScript in the backend. Web is Next.js 15 + React 19.
- **Data:** PostgreSQL via Prisma (`source/apps/api/prisma/schema.prisma`), Redis for the execution queue.
- **Services:** `api` (:4000, control plane), `controller` (:4200, execution + orchestration loop),
  `worker` (:4100, HTTP test runner), `web` (:3000, Next.js console).
- **Tests:** backend uses the built-in `node --test`; web uses Vitest + RTL (unit) and Playwright (E2E).
- **Local infra:** docker compose (Postgres on host port **55432**, Redis 6379).

## Architecture (how a test runs)

```text
web (:3000) ──HTTP──▶ api (:4000) ──enqueue──▶ Redis ──▶ controller (:4200) loop
                         │                                      │ claims job, dispatches
                         │ createRun: quota/secrets/pools/       ▼
                         │ region/metering/audit           worker (:4100) executes
                         ▼                                      │ result
                    Postgres (testRun state machine) ◀──────────┘
```

- The **controller loop** (1s tick) drains execution jobs, AI generation jobs, and the agentic
  orchestrator (`AgentRun` durable state machine). It is N-instance safe via CAS-per-item.
- **AI is advisory:** it proposes candidates (`PENDING_REVIEW`); a human publishes. Agents/service
  principals can never author a canonical test (write-boundary invariant in `services.js`).
- See `source/docs/` for design docs (execution pipeline, scheduling, agentic Phase 1, AI architecture).

## Commands (run from `source/`)

```bash
docker compose up -d postgres redis          # local infra
set -a; . ./.env; set +a                      # load env (copy from .env.example first)
npm install                                   # also generates + syncs the Prisma client (postinstall)
npm run db:migrate && npm run db:seed         # migrate + seed demo data
npm run dev                                   # all 4 services (concurrently)
npm run --silent auth:dev-token -w @aqp/api -- dev-owner org-demo   # dev JWT (12h)

# tests
(cd apps/api && node --test test/*.unit.test.js)   # backend unit
npm run test -w @aqp/web                            # web component (Vitest)
npm run test:e2e -w @aqp/web                        # web E2E (Playwright; needs the stack up)
```

## Non-obvious gotchas

- **Postgres is on host port 55432**, not 5432. `DATABASE_URL` in `.env` reflects this.
- **The seed re-enables `pool-local-demo`** (LOCAL_DOCKER, `--network=none`), which strands runs in
  `RETRYING`. After every `db:seed`, disable it so runs route to the HTTP worker:
  `executionPool.updateMany({ where: { id: "pool-local-demo" }, data: { enabled: false } })`.
- **`prisma migrate dev` currently wants a full reset** (a committed migration was edited post-apply).
  To add a migration without losing data: `migrate diff` → write the SQL as a migration → `db execute`
  → `migrate resolve --applied <name>`. See `.claude/rules/testing.md`.
- **Controller `/health/ready` can hang** (queue depth contends with the reconcile loop). Use `/health/live`.
- Detailed local-run notes live in `.claude/skills/local-stack/SKILL.md`.

## Conventions

See `.claude/rules/` — `code-style.md`, `testing.md`, `api-conventions.md`.

## Skill routing

When the user's request matches an available skill, invoke it via the Skill tool. When in doubt, invoke the skill.

Key routing rules:
- Product ideas/brainstorming → invoke /office-hours
- Strategy/scope → invoke /plan-ceo-review
- Architecture → invoke /plan-eng-review
- Design system/plan review → invoke /design-consultation or /plan-design-review
- Full review pipeline → invoke /autoplan
- Bugs/errors → invoke /investigate
- QA/testing site behavior → invoke /qa or /qa-only
- Code review/diff check → invoke /review
- Visual polish → invoke /design-review
- Ship/deploy/PR → invoke /ship or /land-and-deploy
- Save progress → invoke /context-save
- Resume context → invoke /context-restore
- Author a backlog-ready spec/issue → invoke /spec
