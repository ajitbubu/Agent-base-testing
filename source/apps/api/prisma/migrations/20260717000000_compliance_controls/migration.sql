-- Milestone 5 stores provider references and compliance evidence only. No table
-- in this migration contains a secret-value column.
ALTER TABLE "audit_events"
  ADD COLUMN "project_id" TEXT,
  ADD COLUMN "actor_type" TEXT NOT NULL DEFAULT 'user',
  ADD COLUMN "actor_role" TEXT,
  ADD COLUMN "category" TEXT NOT NULL DEFAULT 'SYSTEM',
  ADD COLUMN "source_ip" TEXT,
  ADD COLUMN "request_id" TEXT,
  ADD COLUMN "correlation_id" TEXT,
  ADD COLUMN "result" TEXT NOT NULL DEFAULT 'SUCCESS',
  ADD COLUMN "reason" TEXT,
  ADD COLUMN "policy_decision" TEXT,
  ADD COLUMN "previous_value_hash" TEXT,
  ADD COLUMN "new_value_hash" TEXT,
  ADD COLUMN "preceding_event_hash" TEXT,
  ADD COLUMN "integrity_hash" TEXT,
  ADD COLUMN "batch_id" TEXT;
CREATE INDEX "audit_events_organization_id_project_id_category_created_at_idx" ON "audit_events"("organization_id", "project_id", "category", "created_at" DESC);
CREATE INDEX "audit_events_batch_id_idx" ON "audit_events"("batch_id");

CREATE TABLE "secret_provider_configs" (
  "id" TEXT PRIMARY KEY, "organization_id" TEXT NOT NULL, "name" TEXT NOT NULL,
  "provider" TEXT NOT NULL, "endpoint" TEXT, "region" TEXT, "credential_reference" TEXT,
  "metadata" JSONB NOT NULL DEFAULT '{}', "enabled" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "secret_provider_configs_organization_id_enabled_idx" ON "secret_provider_configs"("organization_id", "enabled");

CREATE TABLE "secret_references" (
  "id" TEXT PRIMARY KEY, "organization_id" TEXT NOT NULL, "project_id" TEXT,
  "provider_config_id" TEXT, "name" TEXT NOT NULL, "reference_uri" TEXT NOT NULL,
  "description" TEXT, "status" TEXT NOT NULL DEFAULT 'ACTIVE', "classification" TEXT NOT NULL DEFAULT 'SECRET_REFERENCE',
  "owner_user_id" TEXT, "expires_at" TIMESTAMP(3), "rotation_due_at" TIMESTAMP(3), "last_rotated_at" TIMESTAMP(3),
  "disabled_at" TIMESTAMP(3), "revoked_at" TIMESTAMP(3), "allowed_service_accounts" JSONB NOT NULL DEFAULT '[]',
  "dependencies" JSONB NOT NULL DEFAULT '[]', "metadata" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "secret_references_organization_id_reference_uri_key" UNIQUE ("organization_id", "reference_uri")
);
CREATE INDEX "secret_references_organization_id_project_id_status_idx" ON "secret_references"("organization_id", "project_id", "status");
CREATE INDEX "secret_references_expires_at_rotation_due_at_idx" ON "secret_references"("expires_at", "rotation_due_at");

CREATE TABLE "secret_access_events" (
  "id" BIGSERIAL PRIMARY KEY, "organization_id" TEXT NOT NULL, "project_id" TEXT,
  "secret_reference_id" TEXT NOT NULL, "run_id" TEXT, "actor_type" TEXT NOT NULL,
  "actor_id" TEXT NOT NULL, "purpose" TEXT NOT NULL, "result" TEXT NOT NULL,
  "provider_request_id" TEXT, "source_ip" TEXT, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "secret_access_events_organization_id_secret_reference_id_created_at_idx" ON "secret_access_events"("organization_id", "secret_reference_id", "created_at" DESC);
CREATE INDEX "secret_access_events_run_id_idx" ON "secret_access_events"("run_id");

CREATE TABLE "secret_rotation_jobs" (
  "id" TEXT PRIMARY KEY, "organization_id" TEXT NOT NULL, "secret_reference_id" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING', "requested_by" TEXT NOT NULL, "provider_version" TEXT,
  "error" TEXT, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "completed_at" TIMESTAMP(3)
);
CREATE INDEX "secret_rotation_jobs_organization_id_status_created_at_idx" ON "secret_rotation_jobs"("organization_id", "status", "created_at");

CREATE TABLE "audit_batches" (
  "id" TEXT PRIMARY KEY, "organization_id" TEXT NOT NULL, "first_event_id" BIGINT NOT NULL,
  "last_event_id" BIGINT NOT NULL, "event_count" INTEGER NOT NULL, "root_hash" TEXT NOT NULL,
  "signature" TEXT, "signing_key_id" TEXT, "sealed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "archive_uri" TEXT
);
CREATE INDEX "audit_batches_organization_id_sealed_at_idx" ON "audit_batches"("organization_id", "sealed_at" DESC);
CREATE TABLE "audit_integrity_checks" (
  "id" TEXT PRIMARY KEY, "organization_id" TEXT NOT NULL, "status" TEXT NOT NULL,
  "first_event_id" BIGINT, "last_event_id" BIGINT, "events_checked" INTEGER NOT NULL DEFAULT 0,
  "failure_event_id" BIGINT, "details" JSONB NOT NULL DEFAULT '{}', "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "audit_integrity_checks_organization_id_created_at_idx" ON "audit_integrity_checks"("organization_id", "created_at" DESC);

CREATE TABLE "evidence_bundles" (
  "id" TEXT PRIMARY KEY, "organization_id" TEXT NOT NULL, "project_id" TEXT NOT NULL, "run_id" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'READY', "format_version" TEXT NOT NULL DEFAULT '1.0', "manifest" JSONB NOT NULL,
  "bundle_digest" TEXT NOT NULL, "signature" TEXT, "signing_key_id" TEXT, "generated_by" TEXT NOT NULL,
  "generated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "verified_at" TIMESTAMP(3),
  CONSTRAINT "evidence_bundles_organization_id_run_id_key" UNIQUE ("organization_id", "run_id")
);
CREATE INDEX "evidence_bundles_organization_id_project_id_generated_at_idx" ON "evidence_bundles"("organization_id", "project_id", "generated_at" DESC);
CREATE TABLE "evidence_artifacts" (
  "id" TEXT PRIMARY KEY, "bundle_id" TEXT NOT NULL, "organization_id" TEXT NOT NULL, "name" TEXT NOT NULL,
  "media_type" TEXT NOT NULL, "storage_uri" TEXT, "content" JSONB, "size_bytes" BIGINT NOT NULL,
  "classification" TEXT NOT NULL DEFAULT 'CONFIDENTIAL', "masked" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "evidence_artifacts_organization_id_bundle_id_idx" ON "evidence_artifacts"("organization_id", "bundle_id");
CREATE TABLE "artifact_hashes" (
  "id" TEXT PRIMARY KEY, "organization_id" TEXT NOT NULL, "artifact_id" TEXT NOT NULL,
  "algorithm" TEXT NOT NULL DEFAULT 'sha256', "digest" TEXT NOT NULL, "signature" TEXT,
  "signing_key_id" TEXT, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "artifact_hashes_artifact_id_algorithm_key" UNIQUE ("artifact_id", "algorithm")
);
CREATE INDEX "artifact_hashes_organization_id_idx" ON "artifact_hashes"("organization_id");

CREATE TABLE "retention_policies" (
  "id" TEXT PRIMARY KEY, "organization_id" TEXT NOT NULL, "project_id" TEXT, "name" TEXT NOT NULL,
  "resource_type" TEXT NOT NULL, "classification" TEXT, "retain_days" INTEGER NOT NULL,
  "action" TEXT NOT NULL DEFAULT 'DELETE', "priority" INTEGER NOT NULL DEFAULT 0, "enabled" BOOLEAN NOT NULL DEFAULT true,
  "metadata" JSONB NOT NULL DEFAULT '{}', "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "retention_policies_organization_id_project_id_resource_type_enabled_priority_idx" ON "retention_policies"("organization_id", "project_id", "resource_type", "enabled", "priority" DESC);
CREATE TABLE "retention_assignments" (
  "id" TEXT PRIMARY KEY, "organization_id" TEXT NOT NULL, "policy_id" TEXT NOT NULL,
  "resource_type" TEXT NOT NULL, "resource_id" TEXT NOT NULL, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "retention_assignments_organization_id_resource_type_resource_id_key" UNIQUE ("organization_id", "resource_type", "resource_id")
);
CREATE INDEX "retention_assignments_policy_id_idx" ON "retention_assignments"("policy_id");
CREATE TABLE "retention_jobs" (
  "id" TEXT PRIMARY KEY, "organization_id" TEXT NOT NULL, "policy_id" TEXT, "resource_type" TEXT NOT NULL,
  "resource_id" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'PENDING', "attempts" INTEGER NOT NULL DEFAULT 0,
  "scheduled_at" TIMESTAMP(3) NOT NULL, "completed_at" TIMESTAMP(3), "error" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "retention_jobs_organization_id_status_scheduled_at_idx" ON "retention_jobs"("organization_id", "status", "scheduled_at");
CREATE TABLE "legal_holds" (
  "id" TEXT PRIMARY KEY, "organization_id" TEXT NOT NULL, "project_id" TEXT, "name" TEXT NOT NULL,
  "reason" TEXT NOT NULL, "scope" JSONB NOT NULL, "status" TEXT NOT NULL DEFAULT 'ACTIVE', "created_by" TEXT NOT NULL,
  "released_by" TEXT, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "released_at" TIMESTAMP(3)
);
CREATE INDEX "legal_holds_organization_id_status_idx" ON "legal_holds"("organization_id", "status");
CREATE TABLE "preservation_requests" (
  "id" TEXT PRIMARY KEY, "organization_id" TEXT NOT NULL, "legal_hold_id" TEXT NOT NULL,
  "resource_type" TEXT NOT NULL, "resource_id" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'PRESERVED',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "preservation_requests_org_hold_resource_key" UNIQUE ("organization_id", "legal_hold_id", "resource_type", "resource_id")
);
CREATE TABLE "deletion_certificates" (
  "id" TEXT PRIMARY KEY, "organization_id" TEXT NOT NULL, "job_id" TEXT NOT NULL, "resource_type" TEXT NOT NULL,
  "resource_id_hash" TEXT NOT NULL, "method" TEXT NOT NULL, "result" TEXT NOT NULL, "manifest" JSONB NOT NULL,
  "digest" TEXT NOT NULL, "signed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "deletion_certificates_organization_id_signed_at_idx" ON "deletion_certificates"("organization_id", "signed_at" DESC);

CREATE TABLE "data_classifications" (
  "id" TEXT PRIMARY KEY, "organization_id" TEXT, "name" TEXT NOT NULL, "level" INTEGER NOT NULL,
  "description" TEXT NOT NULL, "handling_policy" JSONB NOT NULL DEFAULT '{}',
  CONSTRAINT "data_classifications_organization_id_name_key" UNIQUE ("organization_id", "name")
);
CREATE TABLE "resource_classifications" (
  "id" TEXT PRIMARY KEY, "organization_id" TEXT NOT NULL, "project_id" TEXT, "classification_id" TEXT NOT NULL,
  "resource_type" TEXT NOT NULL, "resource_id" TEXT NOT NULL, "field_path" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "resource_classifications_org_project_resource_idx" ON "resource_classifications"("organization_id", "project_id", "resource_type", "resource_id");

CREATE TABLE "compliance_frameworks" (
  "id" TEXT PRIMARY KEY, "name" TEXT NOT NULL UNIQUE, "version" TEXT NOT NULL,
  "description" TEXT NOT NULL, "disclaimer" TEXT NOT NULL, "enabled" BOOLEAN NOT NULL DEFAULT true
);
CREATE TABLE "compliance_controls" (
  "id" TEXT PRIMARY KEY, "framework_id" TEXT NOT NULL, "external_id" TEXT NOT NULL,
  "title" TEXT NOT NULL, "description" TEXT NOT NULL,
  CONSTRAINT "compliance_controls_framework_id_external_id_key" UNIQUE ("framework_id", "external_id")
);
CREATE INDEX "compliance_controls_framework_id_idx" ON "compliance_controls"("framework_id");
CREATE TABLE "control_mappings" (
  "id" TEXT PRIMARY KEY, "control_id" TEXT NOT NULL, "capability" TEXT NOT NULL,
  "evidence_type" TEXT NOT NULL, "implementation" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'SUPPORTED'
);
CREATE INDEX "control_mappings_control_id_idx" ON "control_mappings"("control_id");
CREATE TABLE "compliance_reports" (
  "id" TEXT PRIMARY KEY, "organization_id" TEXT NOT NULL, "project_id" TEXT, "framework_id" TEXT NOT NULL,
  "report_type" TEXT NOT NULL, "period_start" TIMESTAMP(3) NOT NULL, "period_end" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'COMPLETE', "content" JSONB NOT NULL, "evidence_refs" JSONB NOT NULL DEFAULT '[]',
  "generated_by" TEXT NOT NULL, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "compliance_reports_organization_id_framework_id_created_at_idx" ON "compliance_reports"("organization_id", "framework_id", "created_at" DESC);
CREATE TABLE "privacy_test_templates" (
  "id" TEXT PRIMARY KEY, "key" TEXT NOT NULL UNIQUE, "name" TEXT NOT NULL, "description" TEXT NOT NULL,
  "definition" JSONB NOT NULL, "disclaimer" TEXT NOT NULL
);
