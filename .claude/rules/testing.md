# Testing

Well-tested code is non-negotiable here. Every new codepath gets a test; every bug fix gets a
regression test.

## Backend — `node --test`

- Files: `apps/<svc>/test/*.unit.test.js` (unit), `*.integration.test.js` (integration, run with
  `--test-concurrency=1`). Run: `cd apps/api && node --test test/*.unit.test.js`.
- Import shape: `import test from "node:test"; import assert from "node:assert/strict";`.
- **Prefer pure, injectable units.** Modules take their deps as constructor/factory args so tests
  pass a small in-memory fake instead of a real DB. See `test/agent-run.unit.test.js` (fake
  `agentRun` client with `findFirst`/`findMany`/`updateMany`) and `test/agent-handlers.unit.test.js`
  (injectable `buildService`). Follow that pattern for new orchestration code.
- After a real behavior change, verify end-to-end against the running stack too, not only fakes —
  e.g. drive the flow and read the DB. The strongest evidence is "I ran it and observed X".

## Web — Vitest + Playwright

- Component tier: `apps/web/test/*.test.jsx` (Vitest + RTL, jsdom). Mock at the `apiFetch` seam
  (`vi.spyOn(api, "apiFetch")`), route by path. Run: `npm run test -w @aqp/web`.
- E2E: `apps/web/e2e/*.spec.js` (Playwright). Needs the full stack up + a valid
  `NEXT_PUBLIC_DEV_AUTH_TOKEN`. Run: `npm run test:e2e -w @aqp/web`.
- Async `setState` in a render must settle inside `act(...)` — wrap renders that fire an
  `apiFetch` (see the `renderShell` helper in `app-shell.test.jsx`).

## Database / migrations (important gotcha)

`prisma migrate dev` currently wants a **full DB reset** because a committed migration
(`20260718000000_ai_quality_intelligence`) was edited after being applied. To add a migration
WITHOUT losing seeded data:

```bash
cd source/apps/api
npx prisma migrate diff --from-schema-datasource prisma/schema.prisma \
  --to-schema-datamodel prisma/schema.prisma --script          # the delta SQL
mkdir prisma/migrations/<timestamp>_<name> && $EDITOR .../migration.sql   # save it
npx prisma db execute --file prisma/migrations/<timestamp>_<name>/migration.sql --schema prisma/schema.prisma
npx prisma migrate resolve --applied <timestamp>_<name>          # record it
cd ../.. && npm run db:generate && node apps/api/scripts/sync-prisma-client.mjs
```

The underlying drift is worth fixing properly at some point, but do NOT `migrate reset` a DB you
care about.

## After re-seeding

`npm run db:seed` re-enables `pool-local-demo`, which strands runs in `RETRYING`. Re-disable it:
`executionPool.updateMany({ where: { id: "pool-local-demo" }, data: { enabled: false } })`.
