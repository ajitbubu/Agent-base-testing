-- Project-scoped global variables (roadmap E2). Merged into every run's variables
-- at createRun time (per-run input overrides globals). Sensitive values stay as
-- { secretRef } references, enforced at write and at dispatch.
--
-- NOTE: the schema's ExecutionType `BROWSER` value is pre-existing, unrelated drift
-- (committed to schema.prisma, not yet migrated). It is deliberately NOT applied here
-- so this migration touches only the global-variables column.
ALTER TABLE "projects" ADD COLUMN "global_variables" JSONB NOT NULL DEFAULT '{}';
