"use client";

import { PageHeader, Panel, MetricRow, Metric, Row, Muted } from "@/components/console";
import { Badge } from "@/components/ui/badge";
import { useProjectId } from "@/hooks/useProjectId";
import { useApi } from "@/hooks/useApi";

export default function QualityLabPage() {
  const projectId = useProjectId();
  const scoped = (path) => (projectId ? path : null);
  const { data: engines } = useApi("/api/test-engines", { fallback: [] });
  const { data: contracts } = useApi(scoped(`/api/contracts?projectId=${projectId}`), { fallback: [], enabled: !!projectId });
  const { data: findings } = useApi(scoped(`/api/security/findings?projectId=${projectId}`), { fallback: [], enabled: !!projectId });
  const { data: baselines } = useApi(scoped(`/api/performance/baselines?projectId=${projectId}`), { fallback: [], enabled: !!projectId });
  const { data: graphql } = useApi(scoped(`/api/graphql/schemas?projectId=${projectId}`), { fallback: [], enabled: !!projectId });
  const { data: messaging } = useApi(scoped(`/api/messaging/connections?projectId=${projectId}`), { fallback: [], enabled: !!projectId });
  const { data: databases } = useApi(scoped(`/api/database/connections?projectId=${projectId}`), { fallback: [], enabled: !!projectId });
  const { data: gates } = useApi(scoped(`/api/quality-gates?projectId=${projectId}`), { fallback: [], enabled: !!projectId });
  const { data: plugins } = useApi("/api/plugins", { fallback: [] });

  return (
    <>
      <PageHeader eyebrow="Milestone 7" title="Multi-engine quality lab"
        description="Approved engines and contract, security, performance, GraphQL, messaging, database, and release-gate evidence. Executions remain asynchronous and tenant isolated." />
      <MetricRow>
        <Metric label="Approved engines" value={(engines || []).length} />
        <Metric label="Contracts" value={(contracts || []).length} />
        <Metric label="Open findings" value={(findings || []).filter((f) => f.status === "OPEN").length} />
        <Metric label="Quality gates" value={(gates || []).length} />
      </MetricRow>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Engine registry">
          {(engines || []).map((engine) => (
            <Row key={engine.id} title={engine.name} meta={<Badge variant={engine.enabled ? "success" : "default"}>{engine.enabled ? "enabled" : "disabled"}</Badge>}
              detail={engine.versions?.map((v) => `${v.version} · ${v.protocols.join(", ")}`).join(" | ")} />
          ))}
          {!(engines || []).length && <Muted>No engines are approved for this tenant.</Muted>}
        </Panel>
        <Panel title="Security findings & triage" description="Authorized targets only. Production and destructive checks are disabled by default; risk acceptance is audited and permission-gated.">
          {(findings || []).slice(0, 8).map((f) => (
            <Row key={f.id} title={f.title} meta={`${f.severity} · ${f.status}`} detail={`${f.category} · ${f.owaspReferences?.join(", ")}`} />
          ))}
          {!(findings || []).length && <Muted>No security findings recorded.</Muted>}
        </Panel>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Performance builder & baseline comparison" description="Load profiles enforce virtual-user, duration, request, target, and environment caps. Raw time-series data stays in external metrics storage.">
          {(baselines || []).map((b) => (<Row key={b.id} title={b.name} meta="baseline" detail={JSON.stringify(b.summary)} />))}
          {!(baselines || []).length && <Muted>No reviewed performance baseline has been promoted.</Muted>}
        </Panel>
        <Panel title="GraphQL schema & test builder">
          {(graphql || []).map((s) => (<Row key={s.id} title={s.name} meta="versioned" detail={`${s.endpoint || "Endpoint supplied at execution"} · AI candidates require human review.`} />))}
          {!(graphql || []).length && <Muted>No GraphQL schemas registered.</Muted>}
        </Panel>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Messaging connections & event workflows">
          {(messaging || []).map((c) => (<Row key={c.id} title={c.name} meta={c.protocol} detail={`${c.endpoints.join(", ")} · credentials stored as references`} />))}
          {!(messaging || []).length && <Muted>Add a Kafka or RabbitMQ reference to build bounded publish/consume workflows.</Muted>}
        </Panel>
        <Panel title="Database connections & approved queries">
          {(databases || []).map((c) => (<Row key={c.id} title={c.name} meta={c.readOnly ? "read only" : "blocked"} detail={`${c.engine} · SELECT templates only · row and timeout limits enforced`} />))}
          {!(databases || []).length && <Muted>No read-only database connections registered.</Muted>}
        </Panel>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Quality gates & release profiles">
          {(gates || []).map((g) => (<Row key={g.id} title={g.name} meta={g.releaseProfile || "custom"} detail={`${g.rules.length} deterministic rule(s) · fail, warn, or pass`} />))}
          {!(gates || []).length && <Muted>No quality gates configured.</Muted>}
        </Panel>
        <Panel title="Plugin administration">
          {(plugins || []).map((pl) => (<Row key={pl.id} title={pl.name} meta={pl.versions?.some((v) => v.approvals?.some((a) => a.status === "APPROVED")) ? "approved" : "pending"} detail={`${pl.capabilities.join(", ")} · signed digest and scan required`} />))}
          {!(plugins || []).length && <Muted>No isolated plugins are approved for this tenant.</Muted>}
        </Panel>
      </div>
    </>
  );
}
