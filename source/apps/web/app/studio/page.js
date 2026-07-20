"use client";

import { useState, useEffect, useMemo } from "react";
import { StatusBadge, Muted, Json } from "@/components/console";
import { Button } from "@/components/ui/button";
import { useProjectId } from "@/hooks/useProjectId";
import { useApi } from "@/hooks/useApi";
import { apiPost, apiFetch } from "@/lib/api";
import { Send, Bot, Radio } from "lucide-react";

// Agent Studio — a three-pane cockpit: chat (left) drives an autonomous agent run, the live view
// (center) shows what it's executing, and the steps/code (right) show the test under test.
//
// Center-pane note: the platform tests APIs, not browsers (the browser engine is Phase 2), so the
// "live view" shows API execution today and reserves a slot for the browser viewport later. The
// pane adapts by test type, which is why API and (future) ADA/visual differ here.

const AGENT_ACTIVE = ["PLANNING", "GENERATING", "DISPATCHED", "ANALYZING"];
const RUN_ACTIVE = ["queued", "assigned", "running", "retrying"];
const isPassed = (s) => String(s).toLowerCase() === "passed";

export default function StudioPage() {
  const projectId = useProjectId();
  const scoped = (p) => (projectId ? p : null);
  const { data: projects } = useApi("/api/projects", { fallback: [] });
  const projectName = (projects || []).find((p) => p.id === projectId)?.name || "Project";
  const { data: agentRuns, reload: reloadRuns } = useApi(scoped(`/api/projects/${projectId}/agent-runs`), { fallback: [], enabled: !!projectId });
  const { data: serviceAccounts } = useApi(scoped(`/api/projects/${projectId}/service-accounts`), { fallback: [], enabled: !!projectId });

  const [selectedRunId, setSelectedRunId] = useState(null);
  const activeRunId = selectedRunId || (agentRuns || [])[0]?.id || null;
  const { data: runDetail, reload: reloadDetail } = useApi(activeRunId ? `/api/agent-runs/${activeRunId}` : null, { fallback: null, enabled: !!activeRunId });
  const dispatched = runDetail?.dispatchedRuns || [];

  const [selectedTestRunId, setSelectedTestRunId] = useState(null);
  const activeTestRunId = selectedTestRunId || dispatched[0]?.id || null;
  const { data: testRun, reload: reloadTestRun } = useApi(activeTestRunId ? `/api/test-runs/${activeTestRunId}` : null, { fallback: null, enabled: !!activeTestRunId });
  // Keep the selected test run's status fresh while it's still executing (its lifecycle is
  // independent of the agent's — the badge would otherwise stick at QUEUED after the run passes).
  const testActive = testRun && RUN_ACTIVE.includes(String(testRun.status).toLowerCase());
  useEffect(() => {
    if (!testActive) return undefined;
    const t = setInterval(() => reloadTestRun(), 2000);
    return () => clearInterval(t);
  }, [testActive, reloadTestRun]);

  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("steps");

  // Browser quick-run: type a URL, drive a real headless Chromium, watch the
  // screenshot land in the center pane. Creates a browser test + run directly.
  const [browserUrl, setBrowserUrl] = useState("https://example.com");
  const [browserBusy, setBrowserBusy] = useState(false);
  async function runBrowserTest() {
    if (!projectId || !browserUrl.trim()) return;
    setBrowserBusy(true); setError("");
    try {
      const url = browserUrl.trim();
      const test = await apiPost("/api/tests", {
        projectId, name: `Browser: ${url}`, schemaVersion: "aqp-test/v2",
        steps: [{ id: "nav", type: "navigate", name: `Open ${url}`, url, assertions: [{ type: "url", operator: "contains", expected: url.replace(/^https?:\/\//, "").split("/")[0] }] }]
      });
      const run = await apiPost(`/api/tests/${test.id}/run`, { executionType: "browser" }, { headers: { "Idempotency-Key": crypto.randomUUID() } });
      setSelectedRunId(null); setSelectedTestRunId(run.id); setTab("steps");
    } catch (e) { setError(e.message); } finally { setBrowserBusy(false); }
  }

  // Open-source code export (roadmap E1): fetch the runnable Playwright code for
  // the test the agent ran. Read-only; the user owns the output — download it and
  // it runs with zero dependency on this platform.
  const [exported, setExported] = useState(null);
  const [exporting, setExporting] = useState(false);
  const testCaseId = testRun?.testCaseId || null;
  useEffect(() => { setExported(null); }, [testCaseId]);
  useEffect(() => {
    if (tab !== "export" || !testCaseId) return undefined;
    let cancelled = false;
    setExported(null); setExporting(true);
    apiFetch(`/api/tests/${testCaseId}/export`)
      .then((r) => { if (!cancelled) setExported(r); })
      .catch((e) => { if (!cancelled) setError(e.message); })
      .finally(() => { if (!cancelled) setExporting(false); });
    return () => { cancelled = true; };
  }, [tab, testCaseId]);

  function downloadExport() {
    if (!exported) return;
    const blob = new Blob([exported.code], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = exported.filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  const agentActive = runDetail && AGENT_ACTIVE.includes(runDetail.status);
  useEffect(() => {
    if (!agentActive) return undefined;
    const t = setInterval(() => { reloadDetail(); reloadRuns(); }, 2000);
    return () => clearInterval(t);
  }, [agentActive, reloadDetail, reloadRuns]);

  const selectedSa = (serviceAccounts || []).find((s) => /agent/i.test(s.name))?.id || (serviceAccounts || [])[0]?.id || "";
  const transcript = useMemo(() => buildTranscript({ runDetail, dispatched, projectName }), [runDetail, dispatched, projectName]);
  const steps = testRun?.snapshot?.steps || [];
  const baseUrl = testRun?.snapshot?.environment?.baseUrl || "—";
  // A browser run carries a screenshot in its result (top-level or the latest step).
  const resultSteps = testRun?.result?.steps || [];
  const screenshot = testRun?.result?.screenshot || resultSteps.map((s) => s.screenshot).filter(Boolean).at(-1) || null;
  const isBrowserRun = testRun?.executionType === "browser" || steps.some((s) => ["navigate", "click", "type", "waitForVisible"].includes(s.type));
  const browserUrlShown = steps.find((s) => s.type === "navigate")?.url || baseUrl;

  async function startRun() {
    if (!projectId || !selectedSa) return;
    setBusy(true); setError("");
    try {
      const r = await apiPost(`/api/projects/${projectId}/agent-runs`, { serviceAccountId: selectedSa });
      setSelectedRunId(r.id); setSelectedTestRunId(null); setInput("");
      setTimeout(() => { reloadRuns(); reloadDetail(); }, 500);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  return (
    <div className="flex h-[calc(100vh-7rem)] flex-col">
      <header className="mb-3 flex items-center justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-brand-600">Agent Studio</p>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-gray-900">{projectName}</h1>
        </div>
        {error && <span className="text-sm text-red-700">{error}</span>}
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[minmax(300px,1fr)_1.5fr_minmax(320px,1fr)]">
        {/* LEFT — chat / agent */}
        <Pane>
          <PaneHeader icon={<Bot className="h-4 w-4" />} title="Agent">
            {runDetail && <StatusBadge status={String(runDetail.status).toLowerCase()}>{runDetail.status}</StatusBadge>}
          </PaneHeader>
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-3">
            {!activeRunId && <Muted>Start a run to see the agent plan, dispatch, and analyze your API tests.</Muted>}
            {transcript.map((b, i) => (
              <div key={i} className={`mb-2 max-w-[90%] rounded-lg px-3 py-2 text-sm ${b.role === "user" ? "self-end bg-brand-600 text-white" : "self-start bg-accent text-accent-foreground"}`}>
                {b.text}
              </div>
            ))}
            {agentActive && <div className="self-start rounded-lg bg-accent px-3 py-2 text-sm text-muted-foreground">Working… live</div>}
          </div>
          <div className="border-t border-border p-3">
            <div className="flex items-center gap-2">
              <input
                aria-label="Message the agent"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") startRun(); }}
                placeholder="Describe a run, or press Start to test the suite"
                className="flex-1 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:outline-none"
              />
              <Button size="icon" onClick={startRun} disabled={busy || !projectId || !selectedSa} aria-label="Start agent run">
                <Send className="h-4 w-4" />
              </Button>
            </div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">Runs as {(serviceAccounts || []).find((s) => s.id === selectedSa)?.name || "an agent account"} · the agent proposes and runs, it can never publish.</p>
          </div>
        </Pane>

        {/* CENTER — live view / execution */}
        <Pane>
          <PaneHeader icon={<Radio className="h-4 w-4" />} title="Live view">
            <span className="text-xs text-muted-foreground">{isBrowserRun ? "Browser (headless Chromium)" : "API execution"}</span>
          </PaneHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-2 p-3">
            {/* Browser quick-run: point at a URL, run a real browser test, see the page. */}
            <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); runBrowserTest(); }}>
              <input
                value={browserUrl}
                onChange={(e) => setBrowserUrl(e.target.value)}
                placeholder="https://example.com"
                aria-label="URL to test"
                className="h-9 flex-1 rounded-md border border-input bg-card px-3 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:border-ring"
              />
              <Button size="sm" type="submit" disabled={browserBusy}>{browserBusy ? "Starting…" : "Test in browser"}</Button>
            </form>

            {/* Browser-chrome frame: the live page (screenshot-after) or the API execution list. */}
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border">
              <div className="flex items-center gap-2 border-b border-border bg-gray-50 px-3 py-2">
                <span className="flex gap-1"><Dot /><Dot /><Dot /></span>
                <div className="ml-2 flex-1 truncate rounded bg-white px-2.5 py-1 font-mono text-xs text-muted-foreground">{isBrowserRun ? browserUrlShown : baseUrl}</div>
                {testRun && <StatusBadge status={String(testRun.status).toLowerCase()}>{testRun.status}</StatusBadge>}
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto bg-gray-50/50 p-3">
                {screenshot && (
                  <img src={screenshot} alt="Rendered page" className="w-full rounded border border-border shadow-sm" />
                )}
                {!screenshot && isBrowserRun && testActive && (
                  <div className="flex h-full items-center justify-center"><Muted>Driving the browser…</Muted></div>
                )}
                {!screenshot && !dispatched.length && !isBrowserRun && (
                  <div className="flex h-full flex-col items-center justify-center text-center">
                    <Muted>Point at a URL above to run a live browser test, or start an agent run to stream API execution.</Muted>
                  </div>
                )}
                {!screenshot && dispatched.map((r) => {
                  const active = r.id === activeTestRunId;
                  return (
                    <button
                      key={r.id}
                      onClick={() => setSelectedTestRunId(r.id)}
                      className={`mb-2 flex w-full items-center justify-between rounded-md border px-3 py-2 text-left text-sm transition-colors ${active ? "border-brand-600 bg-white" : "border-border bg-white/60 hover:bg-white"}`}
                    >
                      <span className="truncate font-medium text-gray-900">{r.testCaseId}</span>
                      <StatusBadge status={String(r.status).toLowerCase()}>{r.status}</StatusBadge>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </Pane>

        {/* RIGHT — steps / code */}
        <Pane>
          <PaneHeader
            icon={null}
            title={
              <span className="flex gap-1">
                {["steps", "code", "export"].map((t) => (
                  <button key={t} onClick={() => setTab(t)} className={`rounded px-2 py-0.5 text-sm capitalize ${tab === t ? "bg-accent font-semibold text-accent-foreground" : "text-muted-foreground hover:text-foreground"}`}>{t}</button>
                ))}
              </span>
            }
          >
            {testRun && <StatusBadge status={String(testRun.status).toLowerCase()}>{testRun.status}</StatusBadge>}
          </PaneHeader>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {!steps.length && <Muted>Select an executed test to see its steps. Steps render from the immutable snapshot the agent ran.</Muted>}
            {tab === "steps" && steps.map((step, i) => (
              <div key={step.id || i} className="mb-3 rounded-md border border-border p-3">
                <div className="flex items-start gap-2">
                  <span className="font-mono text-xs font-semibold text-muted-foreground">{i + 1}.</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-gray-900">{step.name || step.id}</p>
                    <p className="truncate font-mono text-xs text-brand-600">
                      {step.request ? `${step.request.method} ${step.request.url}` : `${step.type}${step.url ? ` ${step.url}` : ""}${step.selector ? ` ${step.selector}` : ""}${step.text ? ` "${step.text}"` : ""}`}
                    </p>
                    <ul className="mt-1.5 space-y-1">
                      {(step.assertions || []).map((a, j) => (
                        <li key={j} className="text-xs text-muted-foreground">
                          Assert <span className="font-medium text-gray-700">{a.path ? `${a.type} ${a.path}` : a.type}</span> {a.operator}{a.expected !== undefined ? ` ${JSON.stringify(a.expected)}` : ""}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            ))}
            {tab === "code" && steps.length > 0 && <Json value={testRun.snapshot} />}
            {tab === "export" && (
              <div className="flex min-h-0 flex-col gap-2">
                {!testCaseId && <Muted>Run a test to export it as runnable, open-source code you own — no lock-in.</Muted>}
                {testCaseId && (
                  <>
                    <div className="flex items-center justify-between">
                      <p className="text-xs text-muted-foreground">Runnable Playwright code — yours to keep.</p>
                      <Button size="sm" onClick={downloadExport} disabled={!exported}>Download{exported ? ` ${exported.filename}` : ""}</Button>
                    </div>
                    {exporting && <Muted>Generating…</Muted>}
                    {exported && <pre className="overflow-auto rounded-md bg-muted p-3 text-xs leading-relaxed text-gray-800">{exported.code}</pre>}
                  </>
                )}
              </div>
            )}
          </div>
        </Pane>
      </div>
    </div>
  );
}

function Pane({ children }) {
  return <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xs">{children}</section>;
}

function PaneHeader({ icon, title, children }) {
  return (
    <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
      <span className="flex items-center gap-2 font-display text-sm font-semibold text-gray-900">{icon}{title}</span>
      {children}
    </div>
  );
}

function Dot() {
  return <span className="h-2.5 w-2.5 rounded-full bg-gray-300" />;
}

// Render the agent run's lifecycle as a compact chat transcript, mirroring the studio-cockpit feel.
function buildTranscript({ runDetail, dispatched, projectName }) {
  if (!runDetail) return [];
  const bubbles = [];
  const testIds = runDetail.plan?.testIds || [];
  bubbles.push({ role: "agent", text: `Planning what to test for ${projectName}.` });
  if (testIds.length) bubbles.push({ role: "agent", text: `Selected ${testIds.length} test${testIds.length === 1 ? "" : "s"} using the ${runDetail.plan?.planner || "planner"}.` });
  if (dispatched.length) bubbles.push({ role: "agent", text: `Dispatched ${dispatched.length} test${dispatched.length === 1 ? "" : "s"}. Executing under your governance policy.` });
  if (runDetail.status === "ANALYZING") bubbles.push({ role: "agent", text: "Analyzing results…" });
  if (runDetail.status === "DONE") {
    const passed = dispatched.filter((r) => isPassed(r.status)).length;
    bubbles.push({ role: "agent", text: `Run complete — ${passed}/${dispatched.length} passed. Nothing was published; findings are yours to review.` });
  }
  if (runDetail.status === "FAILED") bubbles.push({ role: "agent", text: `Run failed: ${runDetail.error || "unknown error"}.` });
  return bubbles;
}
