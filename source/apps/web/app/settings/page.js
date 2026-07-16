"use client";

import { PageHeader, Panel, Muted } from "@/components/console";

export default function SettingsPage() {
  return (
    <>
      <PageHeader eyebrow="Configuration" title="Settings" description="Project and account preferences." />
      <Panel title="Settings">
        <Muted>Settings are coming soon. Organization-level controls live under Org Admin; platform controls under Platform Ops.</Muted>
      </Panel>
    </>
  );
}
