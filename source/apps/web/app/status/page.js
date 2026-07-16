"use client";

import { useEffect, useState } from "react";
import { PageMain, PageHeader, ErrorBanner, Panel, Row, Muted, StatusBadge } from "@/components/console";

const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

export default function StatusPage() {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    fetch(`${apiUrl}/api/status`)
      .then(async (response) => { if (!response.ok) throw new Error("Status unavailable"); setStatus(await response.json()); })
      .catch((cause) => setError(cause.message));
  }, []);

  return (
    <PageMain>
      <PageHeader
        eyebrow="AQP Service Status"
        title="Platform status"
        description="Public component, regional, incident, maintenance, and historical status. Tenant impact requires authentication."
      />
      {error && <ErrorBanner>{error}</ErrorBanner>}

      <Panel title="Components">
        {Object.entries(status?.components || {}).map(([component, value]) => (
          <Row
            key={component}
            title={component}
            meta={<StatusBadge status={value} />}
            detail={`${((status?.uptime?.[component]?.availability ?? 1) * 100).toFixed(3)}% over 90 days`}
          />
        ))}
        {!status && <Muted>Loading current status…</Muted>}
      </Panel>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Incidents">
          {(status?.incidents || []).map((incident) => (
            <Row key={incident.id} title={incident.title} meta={<StatusBadge status={incident.status}>{`${incident.severity} · ${incident.status}`}</StatusBadge>} detail={incident.summary} />
          ))}
          {!(status?.incidents || []).length && <Muted>No active incidents.</Muted>}
        </Panel>
        <Panel title="Maintenance">
          {(status?.maintenance || []).map((item) => (
            <Row key={item.id} title={item.title} meta={<StatusBadge status={item.status} />} detail={`${new Date(item.startsAt).toLocaleString()} – ${new Date(item.endsAt).toLocaleString()}`} />
          ))}
          {!(status?.maintenance || []).length && <Muted>No scheduled maintenance.</Muted>}
        </Panel>
      </div>
    </PageMain>
  );
}
