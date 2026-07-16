"use client";

import { useEffect, useState } from "react";
import { PageMain, PageHeader, MetricRow, Metric, Panel, Json } from "@/components/console";

const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
const headers = process.env.NEXT_PUBLIC_DEV_AUTH_TOKEN ? { Authorization: `Bearer ${process.env.NEXT_PUBLIC_DEV_AUTH_TOKEN}` } : {};
const sections = ["tenantInventory", "regions", "subscriptions", "anomalies", "flags", "providers", "engines", "plugins", "incidents", "maintenance", "sessions", "reconciliations", "licenses", "platformRoles", "services", "capacity", "costs", "backups", "recoveryExercises", "regionMigrations", "releases", "lifecycle", "audit"];

export default function PlatformAdminPage() {
  const [data, setData] = useState(null);
  useEffect(() => {
    Promise.all([fetch(`${apiUrl}/api/admin/overview`, { headers }), fetch(`${apiUrl}/api/admin/production-evidence`, { headers })])
      .then(async (responses) => Object.assign({}, ...(await Promise.all(responses.map((response) => response.ok ? response.json() : {})))))
      .then(setData);
  }, []);

  return (
    <PageMain>
      <PageHeader
        eyebrow="Isolated Platform Administration"
        title="Production operations"
        description="Requires an independently assigned platform role and is served by the admin-plane deployment."
      />
      <MetricRow cols={4}>
        <Metric label="Tenants" value={data?.tenants || 0} />
        <Metric label="Open incidents" value={data?.incidents?.length || 0} />
        <Metric label="Cost anomalies" value={data?.anomalies?.length || 0} />
        <Metric label="Regions" value={data?.regions?.length || 0} />
      </MetricRow>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {sections.map((key) => (
          <Panel key={key} title={key.replace(/([A-Z])/g, " $1").replaceAll("_", " ")}>
            <Json value={data?.[key] ?? []} />
          </Panel>
        ))}
      </div>
    </PageMain>
  );
}
