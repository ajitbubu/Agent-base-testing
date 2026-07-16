-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ExecutionType" ADD VALUE 'GRAPHQL';
ALTER TYPE "ExecutionType" ADD VALUE 'MESSAGING';
ALTER TYPE "ExecutionType" ADD VALUE 'DATABASE';

-- AlterTable
ALTER TABLE "execution_snapshots" ADD COLUMN     "engine_id" TEXT,
ADD COLUMN     "engine_version" TEXT,
ADD COLUMN     "protocol" TEXT;

-- AlterTable
ALTER TABLE "test_runs" ADD COLUMN     "engine_id" TEXT,
ADD COLUMN     "engine_version" TEXT,
ADD COLUMN     "protocol" TEXT;

-- CreateTable
CREATE TABLE "test_engines" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "test_engines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "engine_versions" (
    "id" TEXT NOT NULL,
    "engine_id" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "image_digest" TEXT,
    "signature" TEXT,
    "test_definition_versions" TEXT[],
    "protocols" TEXT[],
    "assertion_types" TEXT[],
    "configuration_schema" JSONB NOT NULL DEFAULT '{}',
    "resource_profile" JSONB NOT NULL DEFAULT '{}',
    "runner_types" TEXT[],
    "deprecated" BOOLEAN NOT NULL DEFAULT false,
    "minimum_runner_version" TEXT NOT NULL DEFAULT '1.0.0',
    "security_approval_status" TEXT NOT NULL DEFAULT 'PENDING',
    "vulnerability_scan_status" TEXT NOT NULL DEFAULT 'PENDING',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "engine_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "engine_capabilities" (
    "id" TEXT NOT NULL,
    "engine_version_id" TEXT NOT NULL,
    "capability" TEXT NOT NULL,
    "protocol" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "engine_capabilities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "engine_registry_entries" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT,
    "project_id" TEXT,
    "engine_version_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "organization_allowlist" TEXT[],
    "project_allowlist" TEXT[],
    "approved_by_user_id" TEXT,
    "approved_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "engine_registry_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "engine_policy_assignments" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT,
    "engine_id" TEXT NOT NULL,
    "environment" TEXT,
    "production_enabled" BOOLEAN NOT NULL DEFAULT false,
    "policy" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "engine_policy_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_definitions" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "provider_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contract_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_versions" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "contract_definition_id" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "branch" TEXT,
    "release" TEXT,
    "content" JSONB NOT NULL,
    "content_hash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_verifications" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "contract_version_id" TEXT NOT NULL,
    "consumer_id" TEXT,
    "provider_id" TEXT,
    "run_id" TEXT,
    "status" TEXT NOT NULL,
    "pending" BOOLEAN NOT NULL DEFAULT false,
    "result" JSONB NOT NULL DEFAULT '{}',
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_consumers" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "branch" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_consumers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_providers" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "version" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_providers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_interactions" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "contract_version_id" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "provider_state" JSONB,
    "request" JSONB NOT NULL,
    "expected_response" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_interactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_promotions" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "contract_version_id" TEXT NOT NULL,
    "from_stage" TEXT,
    "to_stage" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "promoted_by" TEXT NOT NULL,
    "evidence" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_promotions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_scans" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "run_id" TEXT,
    "profile" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "authorization" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "security_scans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_findings" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "scan_id" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "confidence" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "owasp_references" TEXT[],
    "location" JSONB NOT NULL,
    "evidence" JSONB NOT NULL,
    "remediation" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "owner_user_id" TEXT,
    "due_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "security_findings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_finding_events" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "finding_id" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "previous_status" TEXT,
    "new_status" TEXT,
    "reason" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "security_finding_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_suppressions" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "finding_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "approved_by" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "security_suppressions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_tests" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "scenario" JSONB NOT NULL,
    "safety_limits" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "performance_tests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_runs" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "performance_test_id" TEXT NOT NULL,
    "run_id" TEXT,
    "baseline_id" TEXT,
    "status" TEXT NOT NULL,
    "metrics_uri" TEXT,
    "comparison" JSONB NOT NULL DEFAULT '{}',
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "performance_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_thresholds" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "performance_test_id" TEXT NOT NULL,
    "metric" TEXT NOT NULL,
    "operator" TEXT NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "performance_thresholds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_baselines" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "performance_test_id" TEXT NOT NULL,
    "performance_run_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "summary" JSONB NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "performance_baselines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_summaries" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "performance_run_id" TEXT NOT NULL,
    "request_count" INTEGER NOT NULL,
    "error_rate" DOUBLE PRECISION NOT NULL,
    "throughput" DOUBLE PRECISION NOT NULL,
    "latency_p50_ms" DOUBLE PRECISION NOT NULL,
    "latency_p90_ms" DOUBLE PRECISION NOT NULL,
    "latency_p95_ms" DOUBLE PRECISION NOT NULL,
    "latency_p99_ms" DOUBLE PRECISION NOT NULL,
    "bytes_received" BIGINT NOT NULL,
    "bytes_sent" BIGINT NOT NULL,
    "checks" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "performance_summaries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "graphql_schemas" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "endpoint" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "graphql_schemas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "graphql_schema_versions" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "graphql_schema_id" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "schema" TEXT NOT NULL,
    "schema_hash" TEXT NOT NULL,
    "breaking_changes" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "graphql_schema_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "messaging_connections" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "protocol" TEXT NOT NULL,
    "endpoints" TEXT[],
    "secret_references" TEXT[],
    "configuration" JSONB NOT NULL DEFAULT '{}',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "messaging_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "messaging_test_definitions" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "messaging_connection_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "protocol" TEXT NOT NULL,
    "definition" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "messaging_test_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "database_connections" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "engine" TEXT NOT NULL DEFAULT 'POSTGRESQL',
    "secret_references" TEXT[],
    "configuration" JSONB NOT NULL DEFAULT '{}',
    "read_only" BOOLEAN NOT NULL DEFAULT true,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "database_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "database_query_templates" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "database_connection_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "parameters" JSONB NOT NULL DEFAULT '[]',
    "max_rows" INTEGER NOT NULL DEFAULT 100,
    "timeout_ms" INTEGER NOT NULL DEFAULT 5000,
    "elevated_approval" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "database_query_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quality_gate_profiles" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT,
    "name" TEXT NOT NULL,
    "release_profile" TEXT,
    "rules" JSONB NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quality_gate_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quality_gate_runs" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "quality_gate_profile_id" TEXT NOT NULL,
    "release_id" TEXT,
    "status" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "evidence" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quality_gate_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quality_gate_results" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "quality_gate_run_id" TEXT NOT NULL,
    "rule_key" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "actual" JSONB,
    "expected" JSONB,
    "message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quality_gate_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plugin_manifests" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "capabilities" TEXT[],
    "hooks" TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plugin_manifests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plugin_versions" (
    "id" TEXT NOT NULL,
    "plugin_manifest_id" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "image_digest" TEXT NOT NULL,
    "signature" TEXT NOT NULL,
    "configuration_schema" JSONB NOT NULL DEFAULT '{}',
    "requested_permissions" JSONB NOT NULL DEFAULT '[]',
    "network_policy" JSONB NOT NULL DEFAULT '{}',
    "resource_limits" JSONB NOT NULL DEFAULT '{}',
    "vulnerability_scan_status" TEXT NOT NULL DEFAULT 'PENDING',
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plugin_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plugin_approvals" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT,
    "plugin_version_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "approved_by" TEXT,
    "approved_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plugin_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "test_engines_key_key" ON "test_engines"("key");

-- CreateIndex
CREATE INDEX "engine_versions_engine_id_enabled_deprecated_idx" ON "engine_versions"("engine_id", "enabled", "deprecated");

-- CreateIndex
CREATE UNIQUE INDEX "engine_versions_engine_id_version_key" ON "engine_versions"("engine_id", "version");

-- CreateIndex
CREATE INDEX "engine_capabilities_engine_version_id_idx" ON "engine_capabilities"("engine_version_id");

-- CreateIndex
CREATE UNIQUE INDEX "engine_capabilities_engine_version_id_capability_protocol_key" ON "engine_capabilities"("engine_version_id", "capability", "protocol");

-- CreateIndex
CREATE INDEX "engine_registry_entries_organization_id_project_id_enabled_idx" ON "engine_registry_entries"("organization_id", "project_id", "enabled");

-- CreateIndex
CREATE INDEX "engine_registry_entries_engine_version_id_status_idx" ON "engine_registry_entries"("engine_version_id", "status");

-- CreateIndex
CREATE INDEX "engine_policy_assignments_organization_id_project_id_engine_idx" ON "engine_policy_assignments"("organization_id", "project_id", "engine_id");

-- CreateIndex
CREATE INDEX "contract_definitions_organization_id_project_id_idx" ON "contract_definitions"("organization_id", "project_id");

-- CreateIndex
CREATE INDEX "contract_versions_organization_id_project_id_created_at_idx" ON "contract_versions"("organization_id", "project_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "contract_versions_contract_definition_id_version_key" ON "contract_versions"("contract_definition_id", "version");

-- CreateIndex
CREATE INDEX "contract_verifications_organization_id_project_id_contract__idx" ON "contract_verifications"("organization_id", "project_id", "contract_version_id");

-- CreateIndex
CREATE UNIQUE INDEX "contract_consumers_organization_id_project_id_name_key" ON "contract_consumers"("organization_id", "project_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "contract_providers_organization_id_project_id_name_key" ON "contract_providers"("organization_id", "project_id", "name");

-- CreateIndex
CREATE INDEX "contract_interactions_organization_id_project_id_contract_v_idx" ON "contract_interactions"("organization_id", "project_id", "contract_version_id");

-- CreateIndex
CREATE INDEX "contract_promotions_organization_id_project_id_contract_ver_idx" ON "contract_promotions"("organization_id", "project_id", "contract_version_id");

-- CreateIndex
CREATE INDEX "security_scans_organization_id_project_id_created_at_idx" ON "security_scans"("organization_id", "project_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "security_findings_organization_id_project_id_status_severit_idx" ON "security_findings"("organization_id", "project_id", "status", "severity");

-- CreateIndex
CREATE INDEX "security_findings_scan_id_idx" ON "security_findings"("scan_id");

-- CreateIndex
CREATE UNIQUE INDEX "security_findings_organization_id_fingerprint_key" ON "security_findings"("organization_id", "fingerprint");

-- CreateIndex
CREATE INDEX "security_finding_events_organization_id_finding_id_created__idx" ON "security_finding_events"("organization_id", "finding_id", "created_at");

-- CreateIndex
CREATE INDEX "security_suppressions_organization_id_project_id_finding_id_idx" ON "security_suppressions"("organization_id", "project_id", "finding_id");

-- CreateIndex
CREATE INDEX "performance_tests_organization_id_project_id_idx" ON "performance_tests"("organization_id", "project_id");

-- CreateIndex
CREATE INDEX "performance_runs_organization_id_project_id_created_at_idx" ON "performance_runs"("organization_id", "project_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "performance_thresholds_organization_id_project_id_performan_idx" ON "performance_thresholds"("organization_id", "project_id", "performance_test_id");

-- CreateIndex
CREATE INDEX "performance_baselines_organization_id_project_id_performanc_idx" ON "performance_baselines"("organization_id", "project_id", "performance_test_id");

-- CreateIndex
CREATE INDEX "performance_summaries_organization_id_project_id_created_at_idx" ON "performance_summaries"("organization_id", "project_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "performance_summaries_performance_run_id_key" ON "performance_summaries"("performance_run_id");

-- CreateIndex
CREATE INDEX "graphql_schemas_organization_id_project_id_idx" ON "graphql_schemas"("organization_id", "project_id");

-- CreateIndex
CREATE INDEX "graphql_schema_versions_organization_id_project_id_created__idx" ON "graphql_schema_versions"("organization_id", "project_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "graphql_schema_versions_graphql_schema_id_version_key" ON "graphql_schema_versions"("graphql_schema_id", "version");

-- CreateIndex
CREATE INDEX "messaging_connections_organization_id_project_id_protocol_idx" ON "messaging_connections"("organization_id", "project_id", "protocol");

-- CreateIndex
CREATE INDEX "messaging_test_definitions_organization_id_project_id_proto_idx" ON "messaging_test_definitions"("organization_id", "project_id", "protocol");

-- CreateIndex
CREATE INDEX "database_connections_organization_id_project_id_enabled_idx" ON "database_connections"("organization_id", "project_id", "enabled");

-- CreateIndex
CREATE INDEX "database_query_templates_organization_id_project_id_databas_idx" ON "database_query_templates"("organization_id", "project_id", "database_connection_id");

-- CreateIndex
CREATE INDEX "quality_gate_profiles_organization_id_project_id_enabled_idx" ON "quality_gate_profiles"("organization_id", "project_id", "enabled");

-- CreateIndex
CREATE INDEX "quality_gate_runs_organization_id_project_id_created_at_idx" ON "quality_gate_runs"("organization_id", "project_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "quality_gate_results_organization_id_project_id_quality_gat_idx" ON "quality_gate_results"("organization_id", "project_id", "quality_gate_run_id");

-- CreateIndex
CREATE UNIQUE INDEX "plugin_manifests_organization_id_key_key" ON "plugin_manifests"("organization_id", "key");

-- CreateIndex
CREATE UNIQUE INDEX "plugin_versions_plugin_manifest_id_version_key" ON "plugin_versions"("plugin_manifest_id", "version");

-- CreateIndex
CREATE INDEX "plugin_approvals_organization_id_project_id_status_idx" ON "plugin_approvals"("organization_id", "project_id", "status");


