"use client";

import { PageHeader, Panel, Muted } from "@/components/console";

export default function EnvironmentsPage() {
  return (
    <>
      <PageHeader eyebrow="Configuration" title="Environments" description="Named base URLs, variables, and secret references that tests execute against." />
      <Panel title="Environments">
        <Muted>Environment management is coming soon. Tests currently resolve their base URL from the test definition and tenant-scoped secret references.</Muted>
      </Panel>
    </>
  );
}
