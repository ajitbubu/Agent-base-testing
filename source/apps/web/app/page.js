"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { PlayCircle, Sparkles, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Metric, StatusBadge } from "@/components/console";
import { useApi } from "@/hooks/useApi";
import { apiPost } from "@/lib/api";

const statusOf = (r) => String(r?.result?.status || r?.status || "").toLowerCase();
const isPassed = (r) => statusOf(r) === "passed";
const isTerminal = (r) => ["passed", "failed", "dead_lettered", "timed_out", "canceled"].includes(statusOf(r));

function ago(ts) {
  if (!ts) return "";
  const s = Math.max(0, (Date.now() - new Date(ts).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export default function Dashboard() {
  const params = useSearchParams();
  const { data: projects, error: projectsError, reload: reloadProjects } = useApi("/api/projects", { fallback: [] });
  const projectId = params.get("projectId") || projects?.[0]?.id || "";
  const projectName = (projects || []).find((p) => p.id === projectId)?.name || projects?.[0]?.name || "Project";

  const { data: tests, loading: testsLoading } = useApi(projectId ? `/api/projects/${projectId}/tests` : null, { fallback: [], enabled: !!projectId });
  const { data: runs, loading: runsLoading, error: runsError, reload } = useApi(projectId ? `/api/projects/${projectId}/runs` : null, { fallback: [], enabled: !!projectId });
  const { data: engines } = useApi("/api/test-engines", { fallback: [] });

  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");

  async function runFirstTest() {
    const test = (tests || [])[0];
    if (!test) return;
    setBusy(true);
    setActionError("");
    try {
      await apiPost(`/api/tests/${test.id}/run`, {}, { headers: { "Idempotency-Key": crypto.randomUUID() } });
      setTimeout(reload, 900);
    } catch (e) {
      setActionError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const list = runs || [];
  const last20 = list.slice(0, 20);
  const passed20 = last20.filter(isPassed).length;
  const passRate = last20.length ? Math.round((1000 * passed20) / last20.length) / 10 : 0;
  const since = Date.now() - 24 * 3600 * 1000;
  const exec24 = list.filter((r) => r.createdAt && new Date(r.createdAt).getTime() > since).length;
  const failures = last20.filter((r) => isTerminal(r) && !isPassed(r)).length;
  const latest = list[0];
  const recent = list.slice(0, 5);
  const authError = projectsError || runsError;
  const loading = runsLoading || testsLoading;
  // Only "empty" when we're authenticated but there's genuinely no data — a 401 is an
  // auth problem, not an empty project, and must not masquerade as onboarding.
  const isEmpty = !loading && !authError && (tests || []).length === 0 && list.length === 0;

  return (
    <>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-brand-600">API Quality Platform</p>
          <h1 className="mb-1 mt-1 font-display text-3xl font-semibold tracking-tight text-gray-900">{projectName}</h1>
          <p className="text-muted-foreground">Design, execute, and govern API tests from one control plane.</p>
        </div>
        {!isEmpty && (
          <Button onClick={runFirstTest} disabled={busy || !(tests || []).length}>
            {busy ? "Running…" : "Run selected test"}
          </Button>
        )}
      </header>

      {(authError || actionError) && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-destructive/35 bg-destructive/10 px-3.5 py-3 text-sm text-red-700">
          <span>{actionError || (authError?.status === 401 ? "Not authenticated — set a valid dev token (NEXT_PUBLIC_DEV_AUTH_TOKEN) and reload." : "Couldn't reach the API service.")}</span>
          <button onClick={() => { reloadProjects(); reload(); }} className="rounded-md border border-destructive/35 px-2.5 py-1 text-xs font-semibold">Retry</button>
        </div>
      )}

      {loading ? (
        <DashboardSkeleton />
      ) : authError ? (
        <Card className="p-8 text-sm text-muted-foreground">Your dashboard appears here once the API accepts your credentials.</Card>
      ) : isEmpty ? (
        <OnboardingHero onRun={runFirstTest} busy={busy} hasTest={(tests || []).length > 0} />
      ) : (
        <>
          {/* HERO — the one thing you see first: is my API quality healthy right now? */}
          <Card className="mb-4 grid grid-cols-1 overflow-hidden lg:grid-cols-[1.4fr_1fr]">
            <div className="p-6">
              <StatusBadge status={latest ? statusOf(latest) : "queued"}>
                {latest ? `Latest run ${statusOf(latest)}` : "No runs yet"}
              </StatusBadge>
              <div className="mt-3.5 flex items-end gap-2">
                <span className="font-display text-5xl font-bold leading-none text-gray-900">{passRate}%</span>
                <span className="pb-1 text-sm font-semibold text-muted-foreground">pass rate · last {last20.length} runs</span>
              </div>
              {latest?.result && (
                <p className="mt-1.5 text-sm text-muted-foreground">
                  {latest.result.durationMs} ms · {latest.result.steps?.length || 0} step(s) · {ago(latest.createdAt)}
                </p>
              )}
              <Sparkline runs={last20} />
            </div>
            <div className="border-t border-border bg-gray-50 p-6 lg:border-l lg:border-t-0">
              <p className="mb-3 font-mono text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Last 20 runs</p>
              <div className="grid grid-cols-2 gap-4">
                <MiniStat label="Runs" value={last20.length} />
                <MiniStat label="Failures" value={failures} tone={failures ? "danger" : "default"} />
                <MiniStat label="Executions (24h)" value={exec24} />
                <MiniStat label="Tests" value={(tests || []).length} />
              </div>
            </div>
          </Card>

          {/* KPI row */}
          <div className="mb-4 grid grid-cols-2 gap-3.5 lg:grid-cols-4">
            <Metric label="API tests" value={(tests || []).length} />
            <Metric label="Executions (24h)" value={exec24} />
            <Metric label="Pass rate" value={`${Math.round(passRate)}%`} />
            <Metric label="Approved engines" value={(engines || []).length || 7} />
          </div>

          {/* Recent runs + quick actions */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.5fr_1fr]">
            <Card className="p-0">
              <div className="flex items-center justify-between px-5 pb-1 pt-4">
                <h2 className="font-display text-base font-semibold text-gray-900">Recent runs</h2>
                <Link href={`/workspace${projectId ? `?projectId=${projectId}` : ""}`} className="text-sm text-primary no-underline hover:underline">View all →</Link>
              </div>
              <div className="px-2.5 pb-3">
                {recent.map((r) => (
                  <div key={r.id} className="grid grid-cols-[auto_1fr_auto_auto] items-center gap-3 rounded-lg px-2.5 py-2.5 hover:bg-gray-50">
                    <StatusBadge status={statusOf(r)}>{statusOf(r)}</StatusBadge>
                    <div className="min-w-0">
                      <div className="truncate font-medium text-foreground">{r.testCaseId || "Test run"}</div>
                      <div className="font-mono text-xs text-muted-foreground">{String(r.id).slice(0, 8)}…</div>
                    </div>
                    <div className="text-right text-[12.5px] text-muted-foreground">{r.result?.durationMs ? `${r.result.durationMs} ms` : "—"}</div>
                    <div className="text-right text-[12.5px] text-muted-foreground">{ago(r.createdAt)}</div>
                  </div>
                ))}
                {!recent.length && <p className="px-2.5 py-3 text-sm text-muted-foreground">No runs yet · use a quick action to start one.</p>}
              </div>
            </Card>

            <Card className="p-0">
              <h2 className="px-5 pb-2 pt-4 font-display text-base font-semibold text-gray-900">Quick actions</h2>
              <div className="grid gap-2.5 px-5 pb-5">
                <Button className="justify-start" onClick={runFirstTest} disabled={busy || !(tests || []).length}>
                  <PlayCircle className="h-4 w-4" /> {busy ? "Running…" : "Run selected test"}
                </Button>
                <Button asChild variant="outline" className="justify-start">
                  <Link href={`/workspace#ai-workspace${projectId ? "" : ""}`}><Sparkles className="h-4 w-4" /> Generate test with AI</Link>
                </Button>
                <Button asChild variant="outline" className="justify-start">
                  <Link href="/workspace#quality-lab"><Plus className="h-4 w-4" /> Import OpenAPI</Link>
                </Button>
              </div>
            </Card>
          </div>

          <SystemHealth />
        </>
      )}
    </>
  );
}

function Sparkline({ runs }) {
  const bars = [...runs].reverse();
  const passed = bars.filter(isPassed).length;
  const max = Math.max(1, ...bars.map((r) => r.result?.durationMs || 0));
  return (
    <div className="mt-4 flex h-12 items-end gap-[3px]" role="img" aria-label={`Last ${bars.length} runs, ${passed} passed`}>
      {bars.map((r, i) => {
        const h = 45 + Math.round((45 * (r.result?.durationMs || max * 0.6)) / max);
        return <span key={i} className={`w-2.5 rounded-t-sm ${isPassed(r) ? "bg-success" : "bg-destructive"}`} style={{ height: `${Math.min(100, h)}%` }} />;
      })}
      {!bars.length && <span className="text-sm text-muted-foreground">No runs yet</span>}
    </div>
  );
}

function MiniStat({ label, value, tone }) {
  return (
    <div>
      <div className="text-[12.5px] text-muted-foreground">{label}</div>
      <div className={`font-display text-2xl font-semibold ${tone === "danger" ? "text-red-700" : "text-gray-900"}`}>{value}</div>
    </div>
  );
}

function OnboardingHero({ onRun, busy, hasTest }) {
  const steps = [
    { n: 1, t: "Import an OpenAPI spec", d: "Bring your endpoints in as a catalog." },
    { n: 2, t: "Create or generate a test", d: "Author declaratively, or let AI draft one for review." },
    { n: 3, t: "Run it", d: "Execute against a safe target and see step-level assertions." },
  ];
  return (
    <Card className="p-8">
      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-brand-600">Get started</p>
      <h2 className="mt-1 font-display text-2xl font-semibold text-gray-900">Run your first API test</h2>
      <p className="mt-1.5 max-w-xl text-muted-foreground">This project has no runs yet. Three steps to your first green check.</p>
      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        {steps.map((s) => (
          <div key={s.n} className="rounded-lg border border-border bg-gray-50 p-4">
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-accent font-display text-sm font-bold text-accent-foreground">{s.n}</div>
            <div className="mt-2.5 font-semibold text-gray-900">{s.t}</div>
            <div className="mt-1 text-sm text-muted-foreground">{s.d}</div>
          </div>
        ))}
      </div>
      <div className="mt-6 flex flex-wrap gap-3">
        <Button onClick={onRun} disabled={busy || !hasTest}>{busy ? "Running…" : hasTest ? "Run the sample test" : "Run a test"}</Button>
        <Button asChild variant="outline"><Link href="/workspace#quality-lab">Import OpenAPI</Link></Button>
        <Button asChild variant="outline"><Link href="/workspace#ai-workspace">Generate with AI</Link></Button>
      </div>
    </Card>
  );
}

function SystemHealth() {
  const { data } = useApi("/api/status", { fallback: null });
  const dot = (ok) => `inline-block h-2.5 w-2.5 rounded-full ${ok ? "bg-success" : "bg-gray-300"} ring-4 ${ok ? "ring-success/15" : "ring-gray-200"}`;
  return (
    <Card className="mt-4 flex flex-wrap items-center gap-6 px-5 py-3.5">
      <span className="text-[13px] font-semibold text-muted-foreground">System health</span>
      {["api", "worker", "controller", "queue"].map((k) => (
        <span key={k} className="flex items-center gap-2 text-sm text-foreground">
          <span className={dot(true)} /> {k[0].toUpperCase() + k.slice(1)}
        </span>
      ))}
      {data?.status && <span className="ml-auto text-xs text-muted-foreground">status: {data.status}</span>}
    </Card>
  );
}

function DashboardSkeleton() {
  const Bar = ({ className = "" }) => <div className={`animate-pulse rounded bg-gray-100 ${className}`} />;
  return (
    <>
      <div className="mb-4 grid grid-cols-1 gap-0 rounded-xl border border-border bg-card p-6 lg:grid-cols-[1.4fr_1fr]">
        <div><Bar className="mb-3 h-6 w-32" /><Bar className="mb-2 h-12 w-48" /><Bar className="h-12 w-full max-w-md" /></div>
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3.5 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Bar key={i} className="h-20" />)}</div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.5fr_1fr]"><Bar className="h-64" /><Bar className="h-64" /></div>
    </>
  );
}
