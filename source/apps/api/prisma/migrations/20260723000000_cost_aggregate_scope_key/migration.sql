ALTER TABLE "cost_aggregates"
  ADD COLUMN "scope_key" TEXT NOT NULL DEFAULT 'platform';

UPDATE "cost_aggregates"
SET "scope_key" = COALESCE("organization_id", 'platform');

DROP INDEX "cost_aggregates_scope_period_dimension_key";

CREATE UNIQUE INDEX "cost_aggregates_scope_period_dimension_key"
  ON "cost_aggregates"("scope_key", "period_start", "period_end", "dimension_type", "dimension_key");
