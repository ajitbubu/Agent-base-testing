-- CreateEnum
CREATE TYPE "PlatformRole" AS ENUM ('PLATFORM_ADMIN', 'BILLING_ADMIN', 'SUPPORT_ENGINEER', 'INCIDENT_COMMANDER', 'COMPLIANCE_ADMIN', 'RELEASE_MANAGER');

-- AlterTable
ALTER TABLE "execution_snapshots" ADD COLUMN     "execution_region" TEXT;

-- AlterTable
ALTER TABLE "test_runs" ADD COLUMN     "execution_region" TEXT;

-- CreateTable
CREATE TABLE "regions" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "role" TEXT NOT NULL DEFAULT 'PASSIVE',
    "data_residency_zones" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "capabilities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "configuration" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "regions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_region_assignments" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "home_region_id" TEXT NOT NULL,
    "permitted_execution_regions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "prohibited_execution_regions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "ai_regions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "artifact_region_id" TEXT,
    "backup_region_id" TEXT,
    "runner_regions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "residency_policy" JSONB NOT NULL DEFAULT '{}',
    "migration_state" TEXT NOT NULL DEFAULT 'STABLE',
    "updated_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_region_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "region_migration_jobs" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "from_region_id" TEXT NOT NULL,
    "to_region_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PLANNED',
    "dry_run" BOOLEAN NOT NULL DEFAULT true,
    "validation" JSONB NOT NULL DEFAULT '{}',
    "requested_by" TEXT NOT NULL,
    "approved_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "region_migration_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "regional_service_health" (
    "id" TEXT NOT NULL,
    "region_id" TEXT NOT NULL,
    "service" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "capacity_percent" DOUBLE PRECISION,
    "replication_lag_ms" INTEGER,
    "details" JSONB NOT NULL DEFAULT '{}',
    "checked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "regional_service_health_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_plans" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "edition" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "trial_days" INTEGER NOT NULL DEFAULT 0,
    "configuration" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscription_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plan_entitlements" (
    "id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plan_entitlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'MANUAL',
    "provider_customer_id" TEXT,
    "provider_subscription_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "trial_ends_at" TIMESTAMP(3),
    "current_period_start" TIMESTAMP(3),
    "current_period_end" TIMESTAMP(3),
    "suspension_reason" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_entitlements" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'PLAN',
    "expires_at" TIMESTAMP(3),
    "reason" TEXT,
    "approved_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_entitlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_meters" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "aggregation" TEXT NOT NULL,
    "billable" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usage_meters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_records" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT,
    "meter_id" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "source" TEXT NOT NULL,
    "dimensions" JSONB NOT NULL DEFAULT '{}',
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "recorded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usage_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_aggregates" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "meter_id" TEXT NOT NULL,
    "period_start" TIMESTAMP(3) NOT NULL,
    "period_end" TIMESTAMP(3) NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "source_count" INTEGER NOT NULL,
    "checksum" TEXT NOT NULL,
    "calculated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usage_aggregates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "provider_invoice_id" TEXT,
    "number" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "subtotal" DOUBLE PRECISION NOT NULL,
    "tax" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "total" DOUBLE PRECISION NOT NULL,
    "period_start" TIMESTAMP(3) NOT NULL,
    "period_end" TIMESTAMP(3) NOT NULL,
    "due_at" TIMESTAMP(3),
    "paid_at" TIMESTAMP(3),
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_items" (
    "id" TEXT NOT NULL,
    "invoice_id" TEXT NOT NULL,
    "meter_key" TEXT,
    "description" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "unit_price" DOUBLE PRECISION NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "invoice_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_events" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT,
    "type" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "external_id" TEXT,
    "actor_id" TEXT,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "billing_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_webhook_events" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_event_id" TEXT NOT NULL,
    "payload_hash" TEXT NOT NULL,
    "signature_verified" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'RECEIVED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMP(3),

    CONSTRAINT "billing_webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credits" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "approved_by" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "licenses" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "edition" TEXT NOT NULL,
    "license_key_id" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "signature" TEXT NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "grace_ends_at" TIMESTAMP(3) NOT NULL,
    "max_users" INTEGER,
    "max_runners" INTEGER,
    "min_version" TEXT,
    "max_version" TEXT,
    "revoked_at" TIMESTAMP(3),
    "revocation_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "licenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "license_features" (
    "id" TEXT NOT NULL,
    "license_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,

    CONSTRAINT "license_features_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feature_flags" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "description" TEXT,
    "default_enabled" BOOLEAN NOT NULL DEFAULT false,
    "kill_switch" BOOLEAN NOT NULL DEFAULT false,
    "owner" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3),
    "configuration" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "feature_flags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feature_flag_assignments" (
    "id" TEXT NOT NULL,
    "flag_id" TEXT NOT NULL,
    "scope_type" TEXT NOT NULL,
    "organization_id" TEXT,
    "project_id" TEXT,
    "region_id" TEXT,
    "role" TEXT,
    "channel" TEXT,
    "percentage" INTEGER NOT NULL DEFAULT 100,
    "enabled" BOOLEAN NOT NULL,
    "reason" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3),

    CONSTRAINT "feature_flag_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_role_assignments" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" "PlatformRole" NOT NULL,
    "region_id" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_role_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_access_requests" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "requested_by" TEXT NOT NULL,
    "ticket_reference" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "requested_scopes" TEXT[],
    "duration_minutes" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING_CUSTOMER',
    "customer_approved_by" TEXT,
    "platform_approved_by" TEXT,
    "rejected_by" TEXT,
    "expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "support_access_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_sessions" (
    "id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "support_user_id" TEXT NOT NULL,
    "scopes" TEXT[],
    "session_metadata" JSONB NOT NULL DEFAULT '{}',
    "recording_metadata" JSONB NOT NULL DEFAULT '{}',
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "terminated_at" TIMESTAMP(3),
    "termination_reason" TEXT,

    CONSTRAINT "support_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "break_glass_sessions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "incident_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "scopes" TEXT[],
    "mfa_verified" BOOLEAN NOT NULL,
    "first_approved_by" TEXT NOT NULL,
    "second_approved_by" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "review_completed_at" TIMESTAMP(3),
    "metadata" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "break_glass_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "incidents" (
    "id" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "commander_id" TEXT NOT NULL,
    "communication_lead_id" TEXT,
    "affected_regions" TEXT[],
    "affected_organizations" TEXT[],
    "started_at" TIMESTAMP(3) NOT NULL,
    "resolved_at" TIMESTAMP(3),
    "mitigation" TEXT,
    "resolution" TEXT,
    "postmortem" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "incidents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "incident_events" (
    "id" TEXT NOT NULL,
    "incident_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "incident_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_windows" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "affected_regions" TEXT[],
    "affected_services" TEXT[],
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "created_by" TEXT NOT NULL,
    "notification" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "maintenance_windows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_slos" (
    "id" TEXT NOT NULL,
    "service" TEXT NOT NULL,
    "indicator" TEXT NOT NULL,
    "target" DOUBLE PRECISION NOT NULL,
    "window_days" INTEGER NOT NULL DEFAULT 30,
    "unit" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "owner" TEXT NOT NULL,
    "configuration" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "service_slos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "slo_measurements" (
    "id" TEXT NOT NULL,
    "slo_id" TEXT NOT NULL,
    "region_id" TEXT,
    "good_events" BIGINT NOT NULL,
    "total_events" BIGINT NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "period_start" TIMESTAMP(3) NOT NULL,
    "period_end" TIMESTAMP(3) NOT NULL,
    "measured_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "slo_measurements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "error_budgets" (
    "id" TEXT NOT NULL,
    "slo_id" TEXT NOT NULL,
    "period_start" TIMESTAMP(3) NOT NULL,
    "period_end" TIMESTAMP(3) NOT NULL,
    "budget_percent" DOUBLE PRECISION NOT NULL,
    "consumed_percent" DOUBLE PRECISION NOT NULL,
    "burn_rate" DOUBLE PRECISION NOT NULL,
    "release_policy" TEXT NOT NULL,
    "calculated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "error_budgets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "backup_records" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT,
    "region_id" TEXT NOT NULL,
    "component" TEXT NOT NULL,
    "location_reference" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "encrypted" BOOLEAN NOT NULL DEFAULT true,
    "checksum" TEXT NOT NULL,
    "size_bytes" BIGINT NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL,
    "completed_at" TIMESTAMP(3),
    "retention_until" TIMESTAMP(3) NOT NULL,
    "verified_at" TIMESTAMP(3),
    "verification" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "backup_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recovery_exercises" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "region_id" TEXT NOT NULL,
    "target_region_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PLANNED',
    "requested_by" TEXT NOT NULL,
    "rpo_target_minutes" INTEGER NOT NULL,
    "rto_target_minutes" INTEGER NOT NULL,
    "observed_rpo_minutes" INTEGER,
    "observed_rto_minutes" INTEGER,
    "steps" JSONB NOT NULL DEFAULT '[]',
    "evidence" JSONB NOT NULL DEFAULT '{}',
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recovery_exercises_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "release_versions" (
    "id" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "database_compatibility" TEXT NOT NULL,
    "api_compatibility" TEXT NOT NULL,
    "migration_plan" JSONB NOT NULL DEFAULT '{}',
    "rollback_plan" JSONB NOT NULL DEFAULT '{}',
    "release_notes" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "release_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "release_rollouts" (
    "id" TEXT NOT NULL,
    "release_id" TEXT NOT NULL,
    "region_id" TEXT,
    "stage" TEXT NOT NULL,
    "percentage" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "health_criteria" JSONB NOT NULL DEFAULT '{}',
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "rolled_back_at" TIMESTAMP(3),

    CONSTRAINT "release_rollouts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_onboarding" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NOT_STARTED',
    "owner_id" TEXT,
    "blocker" TEXT,
    "completion" INTEGER NOT NULL DEFAULT 0,
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_onboarding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "onboarding_steps" (
    "id" TEXT NOT NULL,
    "onboarding_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NOT_STARTED',
    "blocker" TEXT,
    "evidence" JSONB NOT NULL DEFAULT '{}',
    "completed_by" TEXT,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "onboarding_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_offboarding_jobs" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
    "requested_by" TEXT NOT NULL,
    "approved_by" TEXT,
    "reason" TEXT NOT NULL,
    "export_requested" BOOLEAN NOT NULL DEFAULT true,
    "deletion_after" TIMESTAMP(3) NOT NULL,
    "legal_hold_blocked" BOOLEAN NOT NULL DEFAULT false,
    "steps" JSONB NOT NULL DEFAULT '[]',
    "evidence" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "tenant_offboarding_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production_services" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "tier" TEXT NOT NULL,
    "slo_ids" TEXT[],
    "dependencies" TEXT[],
    "runbook_url" TEXT NOT NULL,
    "dashboard_url" TEXT NOT NULL,
    "alert_policy" JSONB NOT NULL,
    "escalation_policy" JSONB NOT NULL,
    "capacity_model" JSONB NOT NULL,
    "recovery_tier" TEXT NOT NULL,
    "data_classification" TEXT NOT NULL,
    "retention_policy" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "production_services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "capacity_forecasts" (
    "id" TEXT NOT NULL,
    "service" TEXT NOT NULL,
    "region_id" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "current_usage" DOUBLE PRECISION NOT NULL,
    "current_capacity" DOUBLE PRECISION NOT NULL,
    "forecast_usage" DOUBLE PRECISION NOT NULL,
    "forecast_at" TIMESTAMP(3) NOT NULL,
    "upper_bound" DOUBLE PRECISION NOT NULL,
    "recommendation" TEXT,
    "measured_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "capacity_forecasts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "regions_key_key" ON "regions"("key");

-- CreateIndex
CREATE INDEX "regions_status_role_idx" ON "regions"("status", "role");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_region_assignments_organization_id_key" ON "tenant_region_assignments"("organization_id");

-- CreateIndex
CREATE INDEX "tenant_region_assignments_home_region_id_migration_state_idx" ON "tenant_region_assignments"("home_region_id", "migration_state");

-- CreateIndex
CREATE INDEX "region_migration_jobs_organization_id_created_at_idx" ON "region_migration_jobs"("organization_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "regional_service_health_status_checked_at_idx" ON "regional_service_health"("status", "checked_at");

-- CreateIndex
CREATE UNIQUE INDEX "regional_service_health_region_id_service_key" ON "regional_service_health"("region_id", "service");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_plans_key_key" ON "subscription_plans"("key");

-- CreateIndex
CREATE UNIQUE INDEX "plan_entitlements_plan_id_key_key" ON "plan_entitlements"("plan_id", "key");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_organization_id_key" ON "subscriptions"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_provider_customer_id_key" ON "subscriptions"("provider_customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_provider_subscription_id_key" ON "subscriptions"("provider_subscription_id");

-- CreateIndex
CREATE INDEX "subscriptions_provider_status_idx" ON "subscriptions"("provider", "status");

-- CreateIndex
CREATE INDEX "tenant_entitlements_organization_id_expires_at_idx" ON "tenant_entitlements"("organization_id", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_entitlements_organization_id_key_key" ON "tenant_entitlements"("organization_id", "key");

-- CreateIndex
CREATE UNIQUE INDEX "usage_meters_key_key" ON "usage_meters"("key");

-- CreateIndex
CREATE INDEX "usage_records_organization_id_meter_id_occurred_at_idx" ON "usage_records"("organization_id", "meter_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "usage_records_organization_id_meter_id_idempotency_key_key" ON "usage_records"("organization_id", "meter_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "usage_aggregates_organization_id_period_start_idx" ON "usage_aggregates"("organization_id", "period_start");

-- CreateIndex
CREATE UNIQUE INDEX "usage_aggregates_organization_id_meter_id_period_start_peri_key" ON "usage_aggregates"("organization_id", "meter_id", "period_start", "period_end");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_provider_invoice_id_key" ON "invoices"("provider_invoice_id");

-- CreateIndex
CREATE INDEX "invoices_organization_id_created_at_idx" ON "invoices"("organization_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "invoices_organization_id_number_key" ON "invoices"("organization_id", "number");

-- CreateIndex
CREATE INDEX "invoice_items_invoice_id_idx" ON "invoice_items"("invoice_id");

-- CreateIndex
CREATE INDEX "billing_events_organization_id_created_at_idx" ON "billing_events"("organization_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "billing_events_provider_external_id_idx" ON "billing_events"("provider", "external_id");

-- CreateIndex
CREATE INDEX "billing_webhook_events_status_received_at_idx" ON "billing_webhook_events"("status", "received_at");

-- CreateIndex
CREATE UNIQUE INDEX "billing_webhook_events_provider_provider_event_id_key" ON "billing_webhook_events"("provider", "provider_event_id");

-- CreateIndex
CREATE INDEX "credits_organization_id_created_at_idx" ON "credits"("organization_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "licenses_license_key_id_key" ON "licenses"("license_key_id");

-- CreateIndex
CREATE INDEX "licenses_organization_id_expires_at_idx" ON "licenses"("organization_id", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "license_features_license_id_key_key" ON "license_features"("license_id", "key");

-- CreateIndex
CREATE UNIQUE INDEX "feature_flags_key_key" ON "feature_flags"("key");

-- CreateIndex
CREATE INDEX "feature_flag_assignments_flag_id_organization_id_project_id_idx" ON "feature_flag_assignments"("flag_id", "organization_id", "project_id", "region_id");

-- CreateIndex
CREATE INDEX "platform_role_assignments_user_id_idx" ON "platform_role_assignments"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "platform_role_assignments_user_id_role_region_id_key" ON "platform_role_assignments"("user_id", "role", "region_id");

-- CreateIndex
CREATE INDEX "support_access_requests_organization_id_status_created_at_idx" ON "support_access_requests"("organization_id", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "support_sessions_organization_id_expires_at_idx" ON "support_sessions"("organization_id", "expires_at");

-- CreateIndex
CREATE INDEX "break_glass_sessions_user_id_status_expires_at_idx" ON "break_glass_sessions"("user_id", "status", "expires_at");

-- CreateIndex
CREATE INDEX "incidents_status_severity_started_at_idx" ON "incidents"("status", "severity", "started_at" DESC);

-- CreateIndex
CREATE INDEX "incident_events_incident_id_created_at_idx" ON "incident_events"("incident_id", "created_at");

-- CreateIndex
CREATE INDEX "maintenance_windows_status_starts_at_idx" ON "maintenance_windows"("status", "starts_at");

-- CreateIndex
CREATE UNIQUE INDEX "service_slos_service_indicator_key" ON "service_slos"("service", "indicator");

-- CreateIndex
CREATE INDEX "slo_measurements_slo_id_period_end_idx" ON "slo_measurements"("slo_id", "period_end" DESC);

-- CreateIndex
CREATE INDEX "error_budgets_burn_rate_period_end_idx" ON "error_budgets"("burn_rate", "period_end");

-- CreateIndex
CREATE UNIQUE INDEX "error_budgets_slo_id_period_start_period_end_key" ON "error_budgets"("slo_id", "period_start", "period_end");

-- CreateIndex
CREATE INDEX "backup_records_region_id_component_completed_at_idx" ON "backup_records"("region_id", "component", "completed_at" DESC);

-- CreateIndex
CREATE INDEX "backup_records_organization_id_completed_at_idx" ON "backup_records"("organization_id", "completed_at" DESC);

-- CreateIndex
CREATE INDEX "recovery_exercises_status_created_at_idx" ON "recovery_exercises"("status", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "release_versions_version_key" ON "release_versions"("version");

-- CreateIndex
CREATE INDEX "release_versions_channel_status_idx" ON "release_versions"("channel", "status");

-- CreateIndex
CREATE INDEX "release_rollouts_release_id_stage_idx" ON "release_rollouts"("release_id", "stage");

-- CreateIndex
CREATE UNIQUE INDEX "customer_onboarding_organization_id_key" ON "customer_onboarding"("organization_id");

-- CreateIndex
CREATE INDEX "customer_onboarding_status_updated_at_idx" ON "customer_onboarding"("status", "updated_at");

-- CreateIndex
CREATE INDEX "onboarding_steps_onboarding_id_ordinal_idx" ON "onboarding_steps"("onboarding_id", "ordinal");

-- CreateIndex
CREATE UNIQUE INDEX "onboarding_steps_onboarding_id_key_key" ON "onboarding_steps"("onboarding_id", "key");

-- CreateIndex
CREATE INDEX "tenant_offboarding_jobs_organization_id_created_at_idx" ON "tenant_offboarding_jobs"("organization_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "tenant_offboarding_jobs_status_deletion_after_idx" ON "tenant_offboarding_jobs"("status", "deletion_after");

-- CreateIndex
CREATE UNIQUE INDEX "production_services_key_key" ON "production_services"("key");

-- CreateIndex
CREATE INDEX "capacity_forecasts_service_region_id_forecast_at_idx" ON "capacity_forecasts"("service", "region_id", "forecast_at");
