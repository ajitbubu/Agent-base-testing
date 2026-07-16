"use client";

import { PageHeader, Panel, Row, Muted } from "@/components/console";
import { Button } from "@/components/ui/button";
import { useProjectId } from "@/hooks/useProjectId";
import { useApi } from "@/hooks/useApi";

export default function CatalogPage() {
  const projectId = useProjectId();
  const { data: contracts, loading } = useApi(projectId ? `/api/contracts?projectId=${projectId}` : null, { fallback: [], enabled: !!projectId });
  const list = contracts || [];
  return (
    <>
      <PageHeader eyebrow="API Catalog" title="Contracts & compatibility" description="Import OpenAPI, publish immutable contract versions, verify providers, and analyze breaking changes."
        action={<Button variant="outline" disabled>Import OpenAPI</Button>} />
      <Panel title="Contract catalog">
        {loading && <Muted>Loading…</Muted>}
        {list.map((contract) => (
          <Row key={contract.id} title={contract.name} meta={contract.type} detail="Publish immutable versions, verify providers, and analyze breaking changes." />
        ))}
        {!loading && !list.length && <Muted>No contracts yet. Import an OpenAPI spec or publish a consumer/provider contract to build the compatibility matrix.</Muted>}
      </Panel>
    </>
  );
}
