"use client";

import { useState } from "react";
import { PageHeader, Panel, Muted, Json, Row, StatusBadge } from "@/components/console";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useProjectId } from "@/hooks/useProjectId";
import { useApi } from "@/hooks/useApi";
import { apiPost } from "@/lib/api";

export default function TestsPage() {
  const projectId = useProjectId();
  const { data: tests, loading, error } = useApi(projectId ? `/api/projects/${projectId}/tests` : null, { fallback: [], enabled: !!projectId });
  const list = tests || [];
  const [selectedId, setSelectedId] = useState(null);
  const selected = list.find((t) => t.id === selectedId) || list[0];
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [generation, setGeneration] = useState(null);
  const [actionError, setActionError] = useState("");

  async function run() {
    if (!selected) return;
    setBusy(true); setActionError("");
    try { await apiPost(`/api/tests/${selected.id}/run`, {}, { headers: { "Idempotency-Key": crypto.randomUUID() } }); }
    catch (e) { setActionError(e.message); } finally { setBusy(false); }
  }
  async function generate() {
    if (!projectId) return;
    setBusy(true); setActionError("");
    try {
      const step = selected?.steps?.[0];
      const data = await apiPost("/api/ai/test-generations",
        { projectId, sourceType: prompt ? "natural_language" : "operation", naturalLanguage: prompt || undefined, operation: { method: step?.request?.method || "GET", path: step?.request?.url?.replace("{{baseUrl}}", "") || "/resource" } },
        { headers: { "Idempotency-Key": crypto.randomUUID() } });
      setGeneration(data);
    } catch (e) { setActionError(e.message); } finally { setBusy(false); }
  }

  return (
    <>
      <PageHeader eyebrow="Authoring" title="Test Suites" description="Declarative API tests for this project. Select one to inspect or run it."
        action={<Button onClick={run} disabled={!selected || busy}>{busy ? "Running…" : "Run selected test"}</Button>} />
      {(error || actionError) && <div className="mb-4 rounded-lg border border-destructive/35 bg-destructive/10 px-3.5 py-3 text-sm text-red-700">{actionError || (error?.status === 401 ? "Not authenticated — check your dev token." : "Couldn't load tests.")}</div>}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[340px_1fr]">
        <Panel title="Test inventory">
          {loading && <Muted>Loading…</Muted>}
          {list.map((test) => (
            <button key={test.id} onClick={() => setSelectedId(test.id)}
              className={`mb-2.5 flex w-full items-center justify-between rounded-md border bg-card px-3 py-3 text-left transition-colors hover:bg-muted ${selected?.id === test.id ? "border-primary bg-accent shadow-focus" : "border-border"}`}>
              <span className="text-foreground">{test.name}</span>
              <small className="text-muted-foreground">{test.steps.length} step(s)</small>
            </button>
          ))}
          {!loading && !list.length && <Muted>No tests yet. Generate one with AI below, or import an OpenAPI spec.</Muted>}
        </Panel>
        <Panel title="Selected test">
          {selected ? (
            <>
              <h3 className="mb-2 font-display text-base font-semibold text-gray-900">{selected.name}</h3>
              <Json value={selected} />
            </>
          ) : <Muted>No test selected.</Muted>}
        </Panel>
      </div>

      <Panel className="mt-4" title="Generate a test with AI" description="Candidates are schema validated, risk scored, and held for human review. They are never executed or published automatically.">
        <Input aria-label="Natural-language test request" placeholder="Optional: describe the tests you want" value={prompt} onChange={(e) => setPrompt(e.target.value)} className="mb-3" />
        <Button variant="secondary" onClick={generate} disabled={busy || !projectId}>{busy ? "Queuing…" : "Generate review candidate"}</Button>
        {generation && <Row title={`Generation ${generation.id}`} meta={<StatusBadge status={String(generation.status).toLowerCase()}>{generation.status}</StatusBadge>} detail="Durably queued · reconnect-safe · review in AI Workspace" />}
      </Panel>
    </>
  );
}
