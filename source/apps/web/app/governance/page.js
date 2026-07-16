"use client";

import { PageHeader, Panel, MetricRow, Metric, Row, Muted, StatusBadge } from "@/components/console";
import { useProjectId } from "@/hooks/useProjectId";
import { useApi } from "@/hooks/useApi";

export default function GovernancePage() {
  const projectId = useProjectId();
  const scoped = (path) => (projectId ? path : null);
  const { data: secrets } = useApi(scoped(`/api/secrets?projectId=${projectId}`), { fallback: [], enabled: !!projectId });
  const { data: frameworks } = useApi("/api/compliance/frameworks", { fallback: [] });
  const { data: retention } = useApi("/api/retention/policies", { fallback: [] });
  const { data: classifications } = useApi("/api/data-classifications", { fallback: [] });
  const { data: integrity } = useApi("/api/audit/integrity", { fallback: null });

  return (
    <>
      <PageHeader eyebrow="Governance" title="Secrets, audit, retention & compliance"
        description="Reference-only secrets, hash-chained audit evidence, retention with legal holds, and compliance-control mappings." />

      <div id="secrets" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Secret inventory" description="Reference metadata only. Plaintext is never displayed.">
          {(secrets || []).length ? (secrets || []).map((s) => (
            <Row key={s.id} title={s.name} meta={<StatusBadge status={String(s.status).toLowerCase()}>{s.status}</StatusBadge>} detail={`${s.referenceUri} · rotation ${s.rotationDueAt || "not scheduled"}`} />
          )) : <Muted>No approved project secret references.</Muted>}
        </Panel>
        <Panel id="audit" title="Audit & evidence integrity">
          <StatusBadge status={String(integrity?.status || "not_verified").toLowerCase()}>{integrity?.status || "NOT_VERIFIED"}</StatusBadge>
          <p className="mt-2 text-sm text-muted-foreground">Explore chained events, secret-access history, evidence manifests, artifact hashes, and verification results through the protected APIs.</p>
        </Panel>
      </div>

      <div id="retention" className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Retention policies & legal holds">
          {(retention || []).map((p) => (<Row key={p.id} title={p.name} meta={`${p.retainDays} days`} detail={`${p.projectId ? "Project override" : "Organization policy"} · ${p.resourceType}`} />))}
          {!(retention || []).length && <Muted>No tenant retention policies configured.</Muted>}
        </Panel>
        <Panel id="compliance" title="Compliance control mappings" description="Evidence support only—these mappings do not certify compliance.">
          {(frameworks || []).map((f) => (<Row key={f.id} title={f.name} meta={f.version} />))}
          {!(frameworks || []).length && <Muted>No compliance frameworks mapped.</Muted>}
        </Panel>
      </div>

      <Panel className="mt-4" title="Data-classification configuration" description="Applies masking, retention, evidence, and future AI-routing handling rules.">
        <MetricRow>
          {(classifications || []).slice(0, 10).map((item) => (<Metric key={item.id} label={item.name.replaceAll("_", " ")} value={`L${item.level}`} />))}
        </MetricRow>
        {!(classifications || []).length && <Muted>No data classifications configured.</Muted>}
      </Panel>
    </>
  );
}
