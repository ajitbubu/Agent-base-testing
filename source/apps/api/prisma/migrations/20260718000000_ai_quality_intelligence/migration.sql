CREATE EXTENSION IF NOT EXISTS vector;

-- CreateTable
CREATE TABLE "ai_provider_configs" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "endpoint" TEXT,
    "credential_reference" TEXT,
    "region" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "configuration" JSONB NOT NULL DEFAULT '{}',
    "circuit_state" TEXT NOT NULL DEFAULT 'CLOSED',
    "failure_count" INTEGER NOT NULL DEFAULT 0,
    "circuit_opened_at" TIMESTAMP(3),
    "last_health_status" TEXT,
    "last_health_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_provider_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_model_configs" (
    "id" TEXT NOT NULL,
    "provider_id" TEXT NOT NULL,
    "organization_id" TEXT,
    "model" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "capabilities" TEXT[],
    "context_window" INTEGER NOT NULL,
    "max_output_tokens" INTEGER NOT NULL,
    "input_cost_per_million" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "output_cost_per_million" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "regions" TEXT[],
    "private_model" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_model_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_policies" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT,
    "name" TEXT NOT NULL,
    "external_ai_enabled" BOOLEAN NOT NULL DEFAULT false,
    "approved_providers" TEXT[],
    "approved_models" TEXT[],
    "required_regions" TEXT[],
    "max_prompt_tokens" INTEGER NOT NULL DEFAULT 4096,
    "max_completion_tokens" INTEGER NOT NULL DEFAULT 1024,
    "daily_token_quota" INTEGER NOT NULL DEFAULT 0,
    "monthly_token_quota" INTEGER NOT NULL DEFAULT 0,
    "per_user_daily_token_quota" INTEGER NOT NULL DEFAULT 0,
    "per_project_daily_token_quota" INTEGER NOT NULL DEFAULT 0,
    "allowed_classifications" TEXT[],
    "prompt_retention_days" INTEGER NOT NULL DEFAULT 0,
    "response_retention_days" INTEGER NOT NULL DEFAULT 0,
    "private_model_only" BOOLEAN NOT NULL DEFAULT false,
    "human_approval_required" BOOLEAN NOT NULL DEFAULT true,
    "automatic_execution_prohibited" BOOLEAN NOT NULL DEFAULT true,
    "daily_cost_ceiling" DECIMAL(12,4) NOT NULL DEFAULT 0,
    "monthly_cost_ceiling" DECIMAL(12,4) NOT NULL DEFAULT 0,
    "cost_warning_threshold" DECIMAL(5,4) NOT NULL DEFAULT 0.8,
    "fallback_allowed" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_prompt_templates" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "intended_use" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_prompt_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_prompt_versions" (
    "id" TEXT NOT NULL,
    "template_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "system_template" TEXT NOT NULL,
    "user_template" TEXT NOT NULL,
    "required_input_schema" JSONB NOT NULL,
    "expected_output_schema" JSONB NOT NULL,
    "provider_compatibility" TEXT[],
    "safety_policy" JSONB NOT NULL,
    "evaluation_status" TEXT NOT NULL DEFAULT 'DRAFT',
    "change_summary" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_prompt_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_requests" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT,
    "actor_type" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "use_case" TEXT NOT NULL,
    "provider_id" TEXT,
    "model_id" TEXT,
    "prompt_template_id" TEXT,
    "prompt_version_id" TEXT,
    "prompt_hash" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "classification_summary" JSONB NOT NULL DEFAULT '{}',
    "redaction_stats" JSONB NOT NULL DEFAULT '{}',
    "policy_decision" TEXT NOT NULL,
    "estimated_input_tokens" INTEGER NOT NULL DEFAULT 0,
    "estimated_output_tokens" INTEGER NOT NULL DEFAULT 0,
    "estimated_cost" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "retry_count" INTEGER NOT NULL DEFAULT 0,
    "fallback_used" BOOLEAN NOT NULL DEFAULT false,
    "error_code" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "ai_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_responses" (
    "id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "content" JSONB,
    "text_content" TEXT,
    "response_hash" TEXT NOT NULL,
    "model_version" TEXT,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "latency_ms" INTEGER NOT NULL,
    "actual_cost" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "validation_status" TEXT NOT NULL,
    "safety_findings" JSONB NOT NULL DEFAULT '[]',
    "retained" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_responses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_usage_records" (
    "id" BIGSERIAL NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT,
    "actor_id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "provider_id" TEXT NOT NULL,
    "model_id" TEXT NOT NULL,
    "use_case" TEXT NOT NULL,
    "input_tokens" INTEGER NOT NULL,
    "output_tokens" INTEGER NOT NULL,
    "estimated_cost" DECIMAL(12,6) NOT NULL,
    "actual_cost" DECIMAL(12,6) NOT NULL,
    "region" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_generation_jobs" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "requested_by" TEXT NOT NULL,
    "source_type" TEXT NOT NULL,
    "source_id" TEXT,
    "idempotency_key" TEXT,
    "use_case" TEXT NOT NULL DEFAULT 'test_generation',
    "input" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "progress" INTEGER NOT NULL DEFAULT 0,
    "request_id" TEXT,
    "error" TEXT,
    "cancel_requested_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "ai_generation_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_generated_tests" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "generation_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "current_version" INTEGER NOT NULL DEFAULT 1,
    "confidence_score" DECIMAL(5,4) NOT NULL,
    "risk_level" TEXT NOT NULL,
    "risk_indicators" JSONB NOT NULL DEFAULT '[]',
    "rationale" TEXT NOT NULL,
    "published_test_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_generated_tests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_generated_test_versions" (
    "id" TEXT NOT NULL,
    "generated_test_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "test_definition" JSONB NOT NULL,
    "source_snapshot" JSONB NOT NULL,
    "change_summary" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_generated_test_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_review_records" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "generated_test_id" TEXT NOT NULL,
    "reviewer_id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "comments" TEXT,
    "rejection_reason" TEXT,
    "from_version" INTEGER,
    "to_version" INTEGER,
    "elevated_approval" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_review_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_feedback" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT,
    "request_id" TEXT,
    "generated_test_id" TEXT,
    "actor_id" TEXT NOT NULL,
    "feedback_type" TEXT NOT NULL,
    "rationale" TEXT,
    "corrected_value" JSONB,
    "quality_rating" INTEGER,
    "reviewer_edit_distance" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_evaluation_datasets" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT,
    "name" TEXT NOT NULL,
    "use_case" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "cases" JSONB NOT NULL,
    "classification" TEXT NOT NULL DEFAULT 'INTERNAL',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_evaluation_datasets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_evaluation_runs" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "dataset_id" TEXT NOT NULL,
    "provider_id" TEXT NOT NULL,
    "model_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "metrics" JSONB NOT NULL DEFAULT '{}',
    "passed" BOOLEAN,
    "requested_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "ai_evaluation_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_evaluation_results" (
    "id" TEXT NOT NULL,
    "evaluation_run_id" TEXT NOT NULL,
    "case_id" TEXT NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "metrics" JSONB NOT NULL,
    "failure_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_evaluation_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "retrieval_documents" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT,
    "source_type" TEXT NOT NULL,
    "source_id" TEXT NOT NULL,
    "source_version" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "classification" TEXT NOT NULL,
    "content_hash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "stale_at" TIMESTAMP(3),
    "retention_until" TIMESTAMP(3),
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "retrieval_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "retrieval_chunks" (
    "id" TEXT NOT NULL,
    "document_id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT,
    "ordinal" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "content_hash" TEXT NOT NULL,
    "classification" TEXT NOT NULL,
    "token_count" INTEGER NOT NULL,
    "embedding_model" TEXT NOT NULL,
    "embedding" JSONB,
    "vector" vector,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "retrieval_chunks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coverage_snapshots" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "api_definition_id" TEXT,
    "release_id" TEXT,
    "scope_type" TEXT NOT NULL,
    "scope_id" TEXT NOT NULL,
    "score" DECIMAL(5,2) NOT NULL,
    "dimensions" JSONB NOT NULL,
    "weights" JSONB NOT NULL,
    "disclaimer" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coverage_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coverage_findings" (
    "id" TEXT NOT NULL,
    "snapshot_id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "operation_id" TEXT,
    "type" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "recommendation" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coverage_findings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "failure_classifications" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "run_id" TEXT NOT NULL,
    "request_id" TEXT,
    "primary_classification" TEXT NOT NULL,
    "secondary_classifications" TEXT[],
    "confidence" DECIMAL(5,4) NOT NULL,
    "evidence_references" JSONB NOT NULL,
    "model_rationale" TEXT NOT NULL,
    "recommended_owner" TEXT,
    "suggested_actions" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "failure_classifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "root_cause_hypotheses" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "run_id" TEXT NOT NULL,
    "request_id" TEXT,
    "hypothesis" TEXT NOT NULL,
    "confidence" DECIMAL(5,4) NOT NULL,
    "evidence_references" JSONB NOT NULL,
    "assumptions" JSONB NOT NULL,
    "suggested_actions" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "root_cause_hypotheses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schema_change_impacts" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "api_definition_id" TEXT NOT NULL,
    "from_version" TEXT NOT NULL,
    "to_version" TEXT NOT NULL,
    "structural_diff" JSONB NOT NULL,
    "breaking_changes" JSONB NOT NULL,
    "impacted_tests" JSONB NOT NULL,
    "impacted_environments" JSONB NOT NULL,
    "recommendations" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
    "request_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "schema_change_impacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_recommendations" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "test_case_id" TEXT,
    "type" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "recommendation" TEXT NOT NULL,
    "evidence" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "request_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "maintenance_recommendations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_provider_configs_organization_id_enabled_priority_idx" ON "ai_provider_configs"("organization_id", "enabled", "priority" DESC);

-- CreateIndex
CREATE INDEX "ai_model_configs_organization_id_enabled_idx" ON "ai_model_configs"("organization_id", "enabled");

-- CreateIndex
CREATE UNIQUE INDEX "ai_model_configs_provider_id_model_organization_id_key" ON "ai_model_configs"("provider_id", "model", "organization_id");

-- CreateIndex
CREATE INDEX "ai_policies_organization_id_enabled_idx" ON "ai_policies"("organization_id", "enabled");

-- CreateIndex
CREATE UNIQUE INDEX "ai_policies_organization_id_project_id_key" ON "ai_policies"("organization_id", "project_id");

-- CreateIndex
CREATE UNIQUE INDEX "ai_prompt_templates_key_key" ON "ai_prompt_templates"("key");

-- CreateIndex
CREATE INDEX "ai_prompt_versions_template_id_active_idx" ON "ai_prompt_versions"("template_id", "active");

-- CreateIndex
CREATE UNIQUE INDEX "ai_prompt_versions_template_id_version_key" ON "ai_prompt_versions"("template_id", "version");

-- CreateIndex
CREATE INDEX "ai_requests_organization_id_project_id_created_at_idx" ON "ai_requests"("organization_id", "project_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "ai_requests_organization_id_status_created_at_idx" ON "ai_requests"("organization_id", "status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "ai_responses_request_id_key" ON "ai_responses"("request_id");

-- CreateIndex
CREATE INDEX "ai_responses_organization_id_created_at_idx" ON "ai_responses"("organization_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "ai_usage_records_organization_id_created_at_idx" ON "ai_usage_records"("organization_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_usage_records_organization_id_project_id_created_at_idx" ON "ai_usage_records"("organization_id", "project_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_usage_records_organization_id_actor_id_created_at_idx" ON "ai_usage_records"("organization_id", "actor_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_generation_jobs_organization_id_project_id_status_create_idx" ON "ai_generation_jobs"("organization_id", "project_id", "status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "ai_generation_jobs_organization_id_idempotency_key_key" ON "ai_generation_jobs"("organization_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "ai_generated_tests_organization_id_project_id_status_create_idx" ON "ai_generated_tests"("organization_id", "project_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "ai_generated_tests_generation_id_idx" ON "ai_generated_tests"("generation_id");

-- CreateIndex
CREATE INDEX "ai_generated_test_versions_generated_test_id_created_at_idx" ON "ai_generated_test_versions"("generated_test_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "ai_generated_test_versions_generated_test_id_version_key" ON "ai_generated_test_versions"("generated_test_id", "version");

-- CreateIndex
CREATE INDEX "ai_review_records_organization_id_project_id_created_at_idx" ON "ai_review_records"("organization_id", "project_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "ai_review_records_generated_test_id_created_at_idx" ON "ai_review_records"("generated_test_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_feedback_organization_id_project_id_created_at_idx" ON "ai_feedback"("organization_id", "project_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "ai_evaluation_datasets_name_version_organization_id_key" ON "ai_evaluation_datasets"("name", "version", "organization_id");

-- CreateIndex
CREATE INDEX "ai_evaluation_runs_organization_id_created_at_idx" ON "ai_evaluation_runs"("organization_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "ai_evaluation_results_evaluation_run_id_idx" ON "ai_evaluation_results"("evaluation_run_id");

-- CreateIndex
CREATE INDEX "retrieval_documents_organization_id_project_id_status_idx" ON "retrieval_documents"("organization_id", "project_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "retrieval_documents_organization_id_project_id_source_type__key" ON "retrieval_documents"("organization_id", "project_id", "source_type", "source_id", "source_version");

-- CreateIndex
CREATE INDEX "retrieval_chunks_organization_id_project_id_classification_idx" ON "retrieval_chunks"("organization_id", "project_id", "classification");

-- CreateIndex
CREATE UNIQUE INDEX "retrieval_chunks_document_id_ordinal_key" ON "retrieval_chunks"("document_id", "ordinal");

-- CreateIndex
CREATE INDEX "coverage_snapshots_organization_id_project_id_created_at_idx" ON "coverage_snapshots"("organization_id", "project_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "coverage_findings_organization_id_project_id_status_idx" ON "coverage_findings"("organization_id", "project_id", "status");

-- CreateIndex
CREATE INDEX "coverage_findings_snapshot_id_idx" ON "coverage_findings"("snapshot_id");

-- CreateIndex
CREATE INDEX "failure_classifications_organization_id_project_id_run_id_idx" ON "failure_classifications"("organization_id", "project_id", "run_id");

-- CreateIndex
CREATE INDEX "root_cause_hypotheses_organization_id_project_id_run_id_idx" ON "root_cause_hypotheses"("organization_id", "project_id", "run_id");

-- CreateIndex
CREATE INDEX "schema_change_impacts_organization_id_project_id_api_defini_idx" ON "schema_change_impacts"("organization_id", "project_id", "api_definition_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "maintenance_recommendations_organization_id_project_id_stat_idx" ON "maintenance_recommendations"("organization_id", "project_id", "status", "created_at" DESC);

