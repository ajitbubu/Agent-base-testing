-- AlterTable
ALTER TABLE "test_runs" ADD COLUMN     "agent_run_id" TEXT;

-- CreateTable
CREATE TABLE "agent_runs" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "service_account_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PLANNING',
    "trigger" TEXT NOT NULL DEFAULT 'manual',
    "plan" JSONB,
    "error" TEXT,
    "locked_at" TIMESTAMP(3),
    "locked_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "agent_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "agent_runs_status_locked_at_idx" ON "agent_runs"("status", "locked_at");

-- CreateIndex
CREATE INDEX "agent_runs_organization_id_project_id_status_idx" ON "agent_runs"("organization_id", "project_id", "status");

-- CreateIndex
CREATE INDEX "test_runs_agent_run_id_status_idx" ON "test_runs"("agent_run_id", "status");
