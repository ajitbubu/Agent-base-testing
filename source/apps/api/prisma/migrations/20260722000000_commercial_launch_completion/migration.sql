-- Complete the operational and commercial launch control models.
ALTER TABLE "region_migration_jobs"
  ADD COLUMN "approved_at" TIMESTAMP(3),
  ADD COLUMN "started_at" TIMESTAMP(3),
  ADD COLUMN "rollback_reference" TEXT,
  ADD COLUMN "replication_lag_limit_ms" INTEGER NOT NULL DEFAULT 30000;

ALTER TABLE "subscriptions"
  ADD COLUMN "contract_starts_at" TIMESTAMP(3),
  ADD COLUMN "contract_ends_at" TIMESTAMP(3),
  ADD COLUMN "renews_at" TIMESTAMP(3),
  ADD COLUMN "canceled_at" TIMESTAMP(3),
  ADD COLUMN "purchase_order" TEXT,
  ADD COLUMN "tax_metadata" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN "discount_metadata" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN "suspension_policy" JSONB NOT NULL DEFAULT '{}';

ALTER TABLE "release_versions"
  ADD COLUMN "deprecation_at" TIMESTAMP(3),
  ADD COLUMN "end_of_support_at" TIMESTAMP(3),
  ADD COLUMN "notified_at" TIMESTAMP(3);

ALTER TABLE "release_rollouts"
  ADD COLUMN "strategy" TEXT NOT NULL DEFAULT 'CANARY',
  ADD COLUMN "migration_check" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN "compatibility_check" JSONB NOT NULL DEFAULT '{}';

ALTER TABLE "tenant_offboarding_jobs"
  ADD COLUMN "current_step" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "approved_at" TIMESTAMP(3),
  ADD COLUMN "export_reference" TEXT,
  ADD COLUMN "deletion_certificate_id" TEXT;

CREATE TABLE "billing_adjustments" (
  "id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "meter_key" TEXT NOT NULL,
  "period_start" TIMESTAMP(3) NOT NULL,
  "period_end" TIMESTAMP(3) NOT NULL,
  "quantity" DOUBLE PRECISION NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
  "requested_by" TEXT NOT NULL,
  "approved_by" TEXT,
  "approved_at" TIMESTAMP(3),
  "usage_record_id" TEXT,
  "evidence" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "billing_adjustments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "service_status_events" (
  "id" TEXT NOT NULL,
  "component" TEXT NOT NULL,
  "region_id" TEXT,
  "visibility" TEXT NOT NULL DEFAULT 'PUBLIC',
  "status" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "incident_id" TEXT,
  "maintenance_id" TEXT,
  "organization_id" TEXT,
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ended_at" TIMESTAMP(3),
  CONSTRAINT "service_status_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "status_subscribers" (
  "id" TEXT NOT NULL,
  "organization_id" TEXT,
  "contact_reference" TEXT NOT NULL,
  "channel" TEXT NOT NULL,
  "components" TEXT[],
  "verified_at" TIMESTAMP(3),
  "unsubscribed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "status_subscribers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "customer_notifications" (
  "id" TEXT NOT NULL,
  "organization_id" TEXT,
  "type" TEXT NOT NULL,
  "channel" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "subject" TEXT NOT NULL,
  "content_reference" TEXT NOT NULL,
  "related_type" TEXT,
  "related_id" TEXT,
  "scheduled_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "delivered_at" TIMESTAMP(3),
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "customer_notifications_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "operational_control_actions" (
  "id" TEXT NOT NULL,
  "incident_id" TEXT NOT NULL,
  "actor_id" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "target_type" TEXT NOT NULL,
  "target_id" TEXT,
  "reason" TEXT NOT NULL,
  "previous_value" JSONB NOT NULL,
  "new_value" JSONB NOT NULL,
  "expires_at" TIMESTAMP(3),
  "reverted_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "operational_control_actions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "api_lifecycle_policies" (
  "id" TEXT NOT NULL,
  "api_version" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "released_at" TIMESTAMP(3) NOT NULL,
  "deprecated_at" TIMESTAMP(3),
  "sunset_at" TIMESTAMP(3),
  "compatibility_window_days" INTEGER NOT NULL DEFAULT 180,
  "minimum_client_version" TEXT,
  "replacement_version" TEXT,
  "migration_guide" TEXT,
  "sdk_versions" JSONB NOT NULL DEFAULT '{}',
  "notification" JSONB NOT NULL DEFAULT '{}',
  "usage_count" BIGINT NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "api_lifecycle_policies_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "platform_cost_records" (
  "id" TEXT NOT NULL,
  "organization_id" TEXT,
  "project_id" TEXT,
  "run_id" TEXT,
  "region_id" TEXT,
  "engine" TEXT,
  "category" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "quantity" DOUBLE PRECISION NOT NULL,
  "unit" TEXT NOT NULL,
  "amount" DECIMAL(14,6) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "idempotency_key" TEXT NOT NULL,
  "dimensions" JSONB NOT NULL DEFAULT '{}',
  "occurred_at" TIMESTAMP(3) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_cost_records_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "cost_aggregates" (
  "id" TEXT NOT NULL,
  "organization_id" TEXT,
  "period_start" TIMESTAMP(3) NOT NULL,
  "period_end" TIMESTAMP(3) NOT NULL,
  "dimension_type" TEXT NOT NULL,
  "dimension_key" TEXT NOT NULL,
  "cost" DECIMAL(14,6) NOT NULL,
  "revenue" DECIMAL(14,6),
  "margin_estimate" DECIMAL(14,6),
  "anomaly" BOOLEAN NOT NULL DEFAULT false,
  "budget_exceeded" BOOLEAN NOT NULL DEFAULT false,
  "source_count" INTEGER NOT NULL,
  "checksum" TEXT NOT NULL,
  "calculated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "cost_aggregates_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "organization_auth_configs" (
  "id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "provider_type" TEXT NOT NULL,
  "issuer" TEXT NOT NULL,
  "client_id" TEXT NOT NULL,
  "discovery_uri" TEXT,
  "domains" TEXT[],
  "enforced" BOOLEAN NOT NULL DEFAULT false,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "organization_auth_configs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "license_revocation_imports" (
  "id" TEXT NOT NULL,
  "source_reference" TEXT NOT NULL,
  "checksum" TEXT NOT NULL,
  "license_key_ids" TEXT[],
  "imported_by" TEXT NOT NULL,
  "imported_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "evidence" JSONB NOT NULL DEFAULT '{}',
  CONSTRAINT "license_revocation_imports_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "billing_adjustments_organization_id_status_created_at_idx" ON "billing_adjustments"("organization_id", "status", "created_at" DESC);
CREATE INDEX "service_status_events_visibility_component_started_at_idx" ON "service_status_events"("visibility", "component", "started_at" DESC);
CREATE INDEX "service_status_events_organization_id_started_at_idx" ON "service_status_events"("organization_id", "started_at" DESC);
CREATE UNIQUE INDEX "status_subscribers_contact_reference_channel_key" ON "status_subscribers"("contact_reference", "channel");
CREATE INDEX "status_subscribers_organization_id_unsubscribed_at_idx" ON "status_subscribers"("organization_id", "unsubscribed_at");
CREATE INDEX "customer_notifications_organization_id_status_scheduled_at_idx" ON "customer_notifications"("organization_id", "status", "scheduled_at");
CREATE INDEX "operational_control_actions_incident_id_created_at_idx" ON "operational_control_actions"("incident_id", "created_at");
CREATE INDEX "operational_control_actions_action_expires_at_idx" ON "operational_control_actions"("action", "expires_at");
CREATE UNIQUE INDEX "api_lifecycle_policies_api_version_key" ON "api_lifecycle_policies"("api_version");
CREATE INDEX "api_lifecycle_policies_status_sunset_at_idx" ON "api_lifecycle_policies"("status", "sunset_at");
CREATE UNIQUE INDEX "platform_cost_records_idempotency_key_key" ON "platform_cost_records"("idempotency_key");
CREATE INDEX "platform_cost_records_organization_id_occurred_at_idx" ON "platform_cost_records"("organization_id", "occurred_at");
CREATE INDEX "platform_cost_records_region_id_category_occurred_at_idx" ON "platform_cost_records"("region_id", "category", "occurred_at");
CREATE UNIQUE INDEX "cost_aggregates_scope_period_dimension_key" ON "cost_aggregates"("organization_id", "period_start", "period_end", "dimension_type", "dimension_key");
CREATE INDEX "cost_aggregates_period_start_dimension_type_anomaly_idx" ON "cost_aggregates"("period_start", "dimension_type", "anomaly");
CREATE UNIQUE INDEX "license_revocation_imports_checksum_key" ON "license_revocation_imports"("checksum");
CREATE UNIQUE INDEX "organization_auth_configs_organization_id_key" ON "organization_auth_configs"("organization_id");
