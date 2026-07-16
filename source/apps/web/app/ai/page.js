"use client";

import { useState } from "react";
import { PageHeader, Panel, MetricRow, Metric, Row, Muted, Json, StatusBadge } from "@/components/console";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useProjectId } from "@/hooks/useProjectId";
import { useApi } from "@/hooks/useApi";
import { apiPost } from "@/lib/api";

export default function AiWorkspacePage() {
  const projectId = useProjectId();
  const scoped = (path) => (projectId ? path : null);
  const { data: reviews, reload: reloadReviews } = useApi(scoped(`/api/ai/reviews?projectId=${projectId}`), { fallback: [], enabled: !!projectId });
  const { data: coverage } = useApi(scoped(`/api/projects/${projectId}/coverage`), { fallback: null, enabled: !!projectId });
  const firstReviewId = (reviews || [])[0]?.id;
  const { data: reviewDetail } = useApi(firstReviewId ? `/api/ai/reviews/${firstReviewId}` : null, { fallback: null, enabled: !!firstReviewId });
  const { data: providers } = useApi("/api/ai/providers", { fallback: [] });
  const { data: policies } = useApi("/api/ai/policies", { fallback: [] });
  const { data: costs } = useApi("/api/ai/costs", { fallback: null });
  const { data: evaluations } = useApi("/api/ai/evaluations", { fallback: [] });
  const { data: maintenance } = useApi(scoped(`/api/projects/${projectId}/maintenance-recommendations`), { fallback: [], enabled: !!projectId });

  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [generation, setGeneration] = useState(null);
  const [actionError, setActionError] = useState("");

  async function generate() {
    if (!projectId) return;
    setBusy(true); setActionError("");
    try {
      const data = await apiPost("/api/ai/test-generations",
        { projectId, sourceType: prompt ? "natural_language" : "operation", naturalLanguage: prompt || undefined, operation: { method: "GET", path: "/resource" } },
        { headers: { "Idempotency-Key": crypto.randomUUID() } });
      setGeneration(data); setTimeout(reloadReviews, 800);
    } catch (e) { setActionError(e.message); } finally { setBusy(false); }
  }

  return (
    <>
      <PageHeader eyebrow="AI Workspace" title="Generation, review & governance"
        description="AI drafts candidates; humans review and publish. Candidates are never executed or published automatically." />
      {actionError && <div className="mb-4 rounded-lg border border-destructive/35 bg-destructive/10 px-3.5 py-3 text-sm text-red-700">{actionError}</div>}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="AI test generation" description="Candidates are schema validated, risk scored, and held for human review.">
          <Input aria-label="Natural-language test request" placeholder="Optional: describe the tests you want" value={prompt} onChange={(e) => setPrompt(e.target.value)} className="mb-3" />
          <Button variant="secondary" onClick={generate} disabled={busy || !projectId}>{busy ? "Queuing…" : "Generate review candidate"}</Button>
          {generation && <Row title={`Generation ${generation.id}`} meta={<StatusBadge status={String(generation.status).toLowerCase()}>{generation.status}</StatusBadge>} detail="Durably queued · reconnect-safe" />}
          <p className="mt-3 text-sm text-muted-foreground">Pending review: {(reviews || []).filter((r) => r.status === "PENDING_REVIEW").length}</p>
        </Panel>
        <Panel title="Quality intelligence">
          <MetricRow cols={2}>
            <Metric label="Coverage score" value={coverage ? `${Number(coverage.score).toFixed(1)}%` : "Not analyzed"} />
            <Metric label="AI mode" value="Private mock" />
          </MetricRow>
          <p className="mt-3 text-sm text-muted-foreground">Coverage, schema impact, failure hypotheses, and maintenance recommendations preserve evidence links and uncertainty.</p>
        </Panel>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Review queue & comparison">
          {(reviews || []).slice(0, 5).map((item) => (
            <Row key={item.id} title={item.rationale} meta={<StatusBadge status={String(item.status).toLowerCase()}>{item.status}</StatusBadge>} detail={`Confidence ${Number(item.confidenceScore).toFixed(2)} · risk ${item.riskLevel} · ${item.riskIndicators?.join(", ") || "no indicators"}`} />
          ))}
          {!(reviews || []).length && <Muted>No generated candidates await review.</Muted>}
          {reviewDetail && (
            <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
              <div><h3 className="mb-2 font-display text-base font-semibold text-gray-900">Source snapshot</h3><Json value={reviewDetail.version?.sourceSnapshot} /></div>
              <div><h3 className="mb-2 font-display text-base font-semibold text-gray-900">Generated test v{reviewDetail.currentVersion}</h3><Json value={reviewDetail.version?.testDefinition} /></div>
            </div>
          )}
        </Panel>
        <Panel title="Maintenance & schema impact">
          {(maintenance || []).map((item) => (<Row key={item.id} title={item.type} meta={item.severity} detail={item.recommendation} />))}
          {!(maintenance || []).length && <Muted>No reviewed maintenance recommendations. Schema-impact findings appear here after analysis.</Muted>}
        </Panel>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="AI provider & policy settings">
          {(providers || []).map((item) => (<Row key={item.id} title={item.name} meta={<Badge variant={item.enabled ? "success" : "default"}>{item.enabled ? item.lastHealthStatus || "enabled" : "disabled"}</Badge>} detail={`${item.type} · ${item.region || "region not set"} · credential ${item.credentialReference ? "reference configured" : "not required"}`} />))}
          {(policies || []).map((item) => (<Row key={item.id} title={item.name} meta={item.externalAiEnabled ? "external approved" : "external disabled"} detail={`${item.projectId ? "Project override" : "Organization policy"} · human approval required`} />))}
          {!(providers || []).length && !(policies || []).length && <Muted>No AI providers or policies configured.</Muted>}
        </Panel>
        <Panel title="AI usage, cost & evaluation">
          <MetricRow>
            <Metric label="Input tokens" value={costs?.inputTokens || 0} />
            <Metric label="Output tokens" value={costs?.outputTokens || 0} />
            <Metric label="Actual cost" value={`$${Number(costs?.actualCost || 0).toFixed(4)}`} />
            <Metric label="Evaluations" value={(evaluations || []).length} />
          </MetricRow>
          {(evaluations || []).slice(0, 5).map((item) => (<Row key={item.id} title={item.status} meta={<Badge variant={item.passed === true ? "success" : item.passed === false ? "destructive" : "default"}>{item.passed === true ? "passed" : item.passed === false ? "failed" : "pending"}</Badge>} detail={JSON.stringify(item.metrics)} />))}
        </Panel>
      </div>
    </>
  );
}
