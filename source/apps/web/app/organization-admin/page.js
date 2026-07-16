"use client";

import { useEffect, useState } from "react";
import { PageMain, PageHeader, Panel, Json } from "@/components/console";

const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
const headers = process.env.NEXT_PUBLIC_DEV_AUTH_TOKEN ? { Authorization: `Bearer ${process.env.NEXT_PUBLIC_DEV_AUTH_TOKEN}` } : {};
const sections = [["Organization profile", "organization"], ["Users, memberships, and roles", "memberships"], ["SSO", "sso"], ["Service accounts", "serviceAccounts"], ["Runners", "runners"], ["Execution pools", "pools"], ["Regions", "regionPolicy"], ["Retention", "retention"], ["AI policy", "aiPolicies"], ["Compliance and privacy", "compliance"], ["Usage", "usage"], ["Billing and subscription", "subscription"], ["Invoices", "invoices"], ["Support access", "support"], ["Audit", "audit"]];

export default function OrganizationAdminPage() {
  const [data, setData] = useState(null);
  useEffect(() => {
    Promise.all([fetch(`${apiUrl}/api/organization-admin`, { headers }), fetch(`${apiUrl}/api/organization-admin/governance`, { headers })])
      .then(async (responses) => Object.assign({}, ...(await Promise.all(responses.map((response) => response.ok ? response.json() : {})))))
      .then(setData);
  }, []);

  return (
    <PageMain>
      <PageHeader
        eyebrow="Organization Administration"
        title={data?.organization?.name || "Tenant controls"}
        description="All data is filtered by the organization derived from the verified authentication token."
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {sections.map(([label, key]) => (
          <Panel key={key} title={label}>
            <Json value={data?.[key] ?? null} />
          </Panel>
        ))}
      </div>
    </PageMain>
  );
}
