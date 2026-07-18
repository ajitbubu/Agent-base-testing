---
description: Review the current diff against this project's conventions and invariants
---

Review the current working diff (`git diff` + staged) for the API Quality Platform. Beyond generic
correctness, check it against this repo's specific rules and invariants:

- **Conventions** (`.claude/rules/`): ESM `.js` imports, named error classes (no bare `Error` /
  catch-all in request paths), `nanoid()` ids, the dense line style, web data via `useApi`/`apiFetch`.
- **API rules** (`.claude/rules/api-conventions.md`): routes wrapped in `asyncRoute`, tenant services
  reused off `req` (not re-`new`ed), `requirePermission`/`requireProject` on project-scoped access.
- **Write-boundary invariant:** no new code path lets a `kind: "service"` principal author a
  canonical test (must go through the review queue). Flag any direct `repository.saveTest` /
  `testRun` write outside `ExecutionService.createRun`.
- **Secrets:** no raw `apiKey`/`credential`/`secret` accepted or stored — secret-reference only.
- **BigInt:** any new response returning a model with BigInt columns wraps with `jsonSafe`.
- **Tests:** every new codepath has a `node --test` (backend) or Vitest/Playwright (web) test; bug
  fixes have a regression test. Injectable-fake pattern for orchestration code.
- **Migrations:** schema changes ship a migration file; do NOT rely on `migrate reset` (see the
  drift note in `.claude/rules/testing.md`).

Report findings by severity with `file:line`, name the specific rule each one violates, and give a
concrete fix. If it's clean, say so and note what you checked.
