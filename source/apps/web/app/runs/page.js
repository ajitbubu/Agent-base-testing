"use client";

import { useState } from "react";
import { PageHeader, Panel, Muted, StatusBadge } from "@/components/console";
import { Card } from "@/components/ui/card";
import { useProjectId } from "@/hooks/useProjectId";
import { useApi } from "@/hooks/useApi";

const statusOf = (r) => String(r?.result?.status || r?.status || "").toLowerCase();
function ago(ts) {
  if (!ts) return "";
  const s = Math.max(0, (Date.now() - new Date(ts).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export default function RunsPage() {
  const projectId = useProjectId();
  const { data: runs, loading, error } = useApi(projectId ? `/api/projects/${projectId}/runs` : null, { fallback: [], enabled: !!projectId });
  const [selectedId, setSelectedId] = useState(null);
  const list = runs || [];
  const selected = list.find((r) => r.id === selectedId) || list[0];

  return (
    <>
      <PageHeader eyebrow="Execution" title="Runs" description="Every test run for this project, newest first. Select a run to inspect its steps and assertions." />
      {error && <div className="mb-4 rounded-lg border border-destructive/35 bg-destructive/10 px-3.5 py-3 text-sm text-red-700">Couldn&apos;t load runs {error.status === 401 ? "— check your dev token." : "."}</div>}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_1.2fr]">
        <Card className="p-0">
          <h2 className="px-5 pb-1 pt-4 font-display text-base font-semibold text-gray-900">History <span className="text-sm font-normal text-muted-foreground">({list.length})</span></h2>
          <div className="max-h-[70vh] overflow-y-auto px-2.5 pb-3">
            {loading && <p className="px-2.5 py-3 text-sm text-muted-foreground">Loading…</p>}
            {!loading && !list.length && <Muted>No runs yet. Start one from Test Suites or the Dashboard.</Muted>}
            {list.map((r) => (
              <button key={r.id} onClick={() => setSelectedId(r.id)}
                className={`grid w-full grid-cols-[auto_1fr_auto] items-center gap-3 rounded-lg px-2.5 py-2.5 text-left transition-colors ${selected?.id === r.id ? "bg-accent" : "hover:bg-gray-50"}`}>
                <StatusBadge status={statusOf(r)}>{statusOf(r)}</StatusBadge>
                <div className="min-w-0">
                  <div className="truncate font-medium text-foreground">{r.testCaseId || "Test run"}</div>
                  <div className="font-mono text-xs text-muted-foreground">{String(r.id).slice(0, 10)}…</div>
                </div>
                <div className="text-right text-xs text-muted-foreground">{ago(r.createdAt)}</div>
              </button>
            ))}
          </div>
        </Card>

        <Panel title="Run detail">
          {!selected && <Muted>Select a run to see its result.</Muted>}
          {selected && (
            <>
              <div className="flex items-center gap-3">
                <StatusBadge status={statusOf(selected)}>{statusOf(selected)}</StatusBadge>
                <span className="font-mono text-xs text-muted-foreground">{selected.id}</span>
              </div>
              {selected.result && <p className="mt-2 text-sm text-muted-foreground">{selected.result.durationMs} ms · {selected.result.steps?.length || 0} step(s) · {ago(selected.createdAt)}</p>}
              {(selected.result?.steps || []).map((step) => (
                <div key={step.id} className="mt-3 rounded-lg border border-border bg-gray-50 p-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <strong className="font-semibold text-gray-900">{step.name}</strong>
                    <StatusBadge status={String(step.status).toLowerCase()}>{step.status}</StatusBadge>
                  </div>
                  <div className="mt-2.5 grid gap-1.5 font-mono text-xs">
                    {(step.assertions || []).map((a, i) => (
                      <div key={i} className={a.passed ? "text-green-700" : "text-red-700"}>{a.type}: {a.operator} {String(a.expected)} — actual {String(a.actual)}</div>
                    ))}
                  </div>
                </div>
              ))}
              {!selected.result && <Muted>This run has no result yet ({statusOf(selected)}).</Muted>}
            </>
          )}
        </Panel>
      </div>
    </>
  );
}
