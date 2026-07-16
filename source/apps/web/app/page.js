"use client";

import { useEffect, useState } from "react";
import {
  LayoutDashboard, Boxes, FlaskConical, Server, PlayCircle, KeyRound,
  ShieldCheck, Archive, ClipboardCheck, Sparkles, Layers, Building2,
  Cog, Settings2, Menu, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { statusVariant, Panel, MetricRow, Metric, CardGrid, Row, AdminCard, Muted, Json } from "@/components/console";

const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
const authHeaders = process.env.NEXT_PUBLIC_DEV_AUTH_TOKEN ? { Authorization: `Bearer ${process.env.NEXT_PUBLIC_DEV_AUTH_TOKEN}` } : {};

const NAV = [
  { label: "Dashboard", icon: LayoutDashboard, active: true },
  { label: "API Catalog", icon: Boxes },
  { label: "Test Suites", icon: FlaskConical },
  { label: "Environments", icon: Server },
  { label: "Runs", icon: PlayCircle },
  { label: "Secrets", icon: KeyRound, href: "#secrets" },
  { label: "Audit evidence", icon: ShieldCheck, href: "#audit" },
  { label: "Retention & holds", icon: Archive, href: "#retention" },
  { label: "Compliance mappings", icon: ClipboardCheck, href: "#compliance" },
  { label: "AI quality workspace", icon: Sparkles, href: "#ai-workspace" },
  { label: "Multi-engine quality lab", icon: Layers, href: "#quality-lab" },
  { label: "Organization admin", icon: Building2, href: "#organization-admin" },
  { label: "Platform operations", icon: Cog, href: "#platform-admin" },
  { label: "Settings", icon: Settings2 },
];

export default function Home() {
  const [projects, setProjects] = useState([]);
  const [tests, setTests] = useState([]);
  const [runs, setRuns] = useState([]);
  const [governance, setGovernance] = useState({ secrets: [], frameworks: [], retention: [], classifications: [], integrity: null });
  const [ai, setAi] = useState({ reviews: [], reviewDetail: null, coverage: null, generation: null, providers: [], policies: [], costs: null, evaluations: [], maintenance: [] });
  const [qualityLab, setQualityLab] = useState({ engines: [], contracts: [], findings: [], baselines: [], graphql: [], messaging: [], databases: [], gates: [], plugins: [] });
  const [production, setProduction] = useState({ regions: [], regionPolicy: null, subscription: null, usage: [], onboarding: null, serviceHealth: null, incidents: [], flags: [], organizationAdmin: null, platformAdmin: null, status: null, backups: [], costs: [] });
  const [generationPrompt, setGenerationPrompt] = useState("");
  const [selectedTest, setSelectedTest] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  async function load() {
    setError("");
    try {
      const [projectResponse, contextResponse] = await Promise.all([fetch(`${apiUrl}/api/projects`, { headers: authHeaders }), fetch(`${apiUrl}/api/auth/context`, { headers: authHeaders })]);
      const projectData = await projectResponse.json(); const authContext = contextResponse.ok ? await contextResponse.json() : null;
      setProjects(projectData);
      if (projectData[0]) {
        const [testResponse, runResponse] = await Promise.all([
          fetch(`${apiUrl}/api/projects/${projectData[0].id}/tests`, { headers: authHeaders }),
          fetch(`${apiUrl}/api/projects/${projectData[0].id}/runs`, { headers: authHeaders })
        ]);
        const testData = await testResponse.json();
        setTests(testData);
        setSelectedTest(testData[0] || null);
        setRuns(await runResponse.json());
        const governanceResponses = await Promise.all([
          fetch(`${apiUrl}/api/secrets?projectId=${projectData[0].id}`, { headers: authHeaders }),
          fetch(`${apiUrl}/api/compliance/frameworks`, { headers: authHeaders }),
          fetch(`${apiUrl}/api/retention/policies`, { headers: authHeaders }),
          fetch(`${apiUrl}/api/data-classifications`, { headers: authHeaders }),
          fetch(`${apiUrl}/api/audit/integrity`, { headers: authHeaders })
        ]);
        const values = await Promise.all(governanceResponses.map(async (response) => response.ok ? response.json() : null));
        setGovernance({ secrets: values[0] || [], frameworks: values[1] || [], retention: values[2] || [], classifications: values[3] || [], integrity: values[4] });
        const [reviewResponse, coverageResponse] = await Promise.all([fetch(`${apiUrl}/api/ai/reviews?projectId=${projectData[0].id}`, { headers: authHeaders }), fetch(`${apiUrl}/api/projects/${projectData[0].id}/coverage`, { headers: authHeaders })]);
        const [reviews, coverage] = await Promise.all([reviewResponse.ok ? reviewResponse.json() : [], coverageResponse.ok ? coverageResponse.json() : null]);
        const aiResponses = await Promise.all([
          reviews[0] ? fetch(`${apiUrl}/api/ai/reviews/${reviews[0].id}`, { headers: authHeaders }) : null,
          fetch(`${apiUrl}/api/ai/providers`, { headers: authHeaders }), fetch(`${apiUrl}/api/ai/policies`, { headers: authHeaders }), fetch(`${apiUrl}/api/ai/costs`, { headers: authHeaders }), fetch(`${apiUrl}/api/ai/evaluations`, { headers: authHeaders }), fetch(`${apiUrl}/api/projects/${projectData[0].id}/maintenance-recommendations`, { headers: authHeaders })
        ]);
        const parsed = await Promise.all(aiResponses.map(async (response) => response?.ok ? response.json() : null));
        setAi((current) => ({ ...current, reviews, coverage, reviewDetail: parsed[0], providers: parsed[1] || [], policies: parsed[2] || [], costs: parsed[3], evaluations: parsed[4] || [], maintenance: parsed[5] || [] }));
        const domainResponses = await Promise.all([
          fetch(`${apiUrl}/api/test-engines`, { headers: authHeaders }), fetch(`${apiUrl}/api/contracts?projectId=${projectData[0].id}`, { headers: authHeaders }),
          fetch(`${apiUrl}/api/security/findings?projectId=${projectData[0].id}`, { headers: authHeaders }), fetch(`${apiUrl}/api/performance/baselines?projectId=${projectData[0].id}`, { headers: authHeaders }),
          fetch(`${apiUrl}/api/graphql/schemas?projectId=${projectData[0].id}`, { headers: authHeaders }), fetch(`${apiUrl}/api/messaging/connections?projectId=${projectData[0].id}`, { headers: authHeaders }),
          fetch(`${apiUrl}/api/database/connections?projectId=${projectData[0].id}`, { headers: authHeaders }), fetch(`${apiUrl}/api/quality-gates?projectId=${projectData[0].id}`, { headers: authHeaders }), fetch(`${apiUrl}/api/plugins`, { headers: authHeaders })
        ]);
        const domainValues = await Promise.all(domainResponses.map(async (response) => response.ok ? response.json() : []));
        setQualityLab({ engines: domainValues[0], contracts: domainValues[1], findings: domainValues[2], baselines: domainValues[3], graphql: domainValues[4], messaging: domainValues[5], databases: domainValues[6], gates: domainValues[7], plugins: domainValues[8] });
        const productionResponses = await Promise.all([
          fetch(`${apiUrl}/api/regions`, { headers: authHeaders }), fetch(`${apiUrl}/api/organizations/${authContext?.organizationId}/region-policy`, { headers: authHeaders }),
          fetch(`${apiUrl}/api/subscription`, { headers: authHeaders }), fetch(`${apiUrl}/api/subscription/usage`, { headers: authHeaders }),
          fetch(`${apiUrl}/api/onboarding`, { headers: authHeaders }), fetch(`${apiUrl}/api/admin/service-health`, { headers: authHeaders }),
          fetch(`${apiUrl}/api/admin/incidents`, { headers: authHeaders }), fetch(`${apiUrl}/api/admin/feature-flags`, { headers: authHeaders }),
          fetch(`${apiUrl}/api/organization-admin`, { headers: authHeaders }), fetch(`${apiUrl}/api/admin/overview`, { headers: authHeaders }), fetch(`${apiUrl}/api/status/private`, { headers: authHeaders }), fetch(`${apiUrl}/api/admin/backups`, { headers: authHeaders }), fetch(`${apiUrl}/api/admin/costs`, { headers: authHeaders })
        ]);
        const productionValues = await Promise.all(productionResponses.map(async (response) => response.ok ? response.json() : null));
        setProduction({ regions: productionValues[0] || [], regionPolicy: productionValues[1], subscription: productionValues[2], usage: productionValues[3] || [], onboarding: productionValues[4], serviceHealth: productionValues[5], incidents: productionValues[6] || [], flags: productionValues[7] || [], organizationAdmin: productionValues[8], platformAdmin: productionValues[9], status: productionValues[10], backups: productionValues[11] || [], costs: productionValues[12] || [] });
      }
    } catch {
      setError("Cannot reach the API service. Start the API and worker, then refresh.");
    }
  }

  useEffect(() => { load(); }, []);

  async function execute() {
    if (!selectedTest) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`${apiUrl}/api/tests/${selectedTest.id}/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID(), ...authHeaders },
        body: JSON.stringify({})
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Execution failed");
      setRuns((current) => [data, ...current]);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function generateCandidate() {
    if (!projects[0]) return; setBusy(true); setError("");
    try {
      const step = selectedTest?.steps?.[0]; const response = await fetch(`${apiUrl}/api/ai/test-generations`, { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID(), ...authHeaders }, body: JSON.stringify({ projectId: projects[0].id, sourceType: generationPrompt ? "natural_language" : "operation", naturalLanguage: generationPrompt || undefined, operation: { method: step?.request?.method || "GET", path: step?.request?.url?.replace("{{baseUrl}}", "") || "/resource" } }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "Generation request failed"); setAi((current) => ({ ...current, generation: data }));
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  const latest = runs[0];
  const latestStatus = latest?.result?.status || latest?.status;

  return (
    <div className="grid min-h-screen grid-cols-1 md:grid-cols-[248px_1fr]">
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 bg-gray-900/50 md:hidden" onClick={() => setMobileNavOpen(false)} aria-hidden="true" />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 transform overflow-y-auto bg-sidebar px-4 py-6 text-sidebar-foreground transition-transform duration-200 ease-out md:static md:z-auto md:w-auto md:translate-x-0 ${mobileNavOpen ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div className="mb-8 flex items-center justify-between">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-sidebar-primary font-display text-lg font-bold tracking-tight text-primary-foreground shadow-sm">
            AQP
          </div>
          <button
            className="rounded-md p-1.5 text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent/60 hover:text-white md:hidden"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <nav className="grid gap-1">
          {NAV.map(({ label, icon: Icon, href, active }) => (
            <a
              key={label}
              href={href}
              onClick={() => setMobileNavOpen(false)}
              className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium no-underline transition-colors ${
                active
                  ? "bg-sidebar-accent text-white"
                  : "text-sidebar-foreground/65 hover:bg-sidebar-accent/60 hover:text-white"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" strokeWidth={2} />
              <span>{label}</span>
            </a>
          ))}
        </nav>
      </aside>

      <main className="mx-auto w-full max-w-[1500px] p-6 md:p-8">
        <div className="mb-4 flex items-center gap-3 md:hidden">
          <button
            className="rounded-md border border-border bg-card p-2 text-foreground shadow-xs transition-colors hover:bg-muted"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="font-display text-base font-semibold text-gray-900">API Quality Platform</span>
        </div>
        <header className="mb-7 flex items-center justify-between gap-5">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-brand-600">API Quality Platform</p>
            <h1 className="mb-2 mt-1 font-display text-3xl font-semibold tracking-tight text-gray-900">
              {projects[0]?.name || "Loading project..."}
            </h1>
            <p className="text-muted-foreground">Design, execute, and govern API tests from one control plane.</p>
          </div>
          <Button onClick={execute} disabled={!selectedTest || busy}>
            {busy ? "Executing…" : "Run selected test"}
          </Button>
        </header>

        {error && (
          <div className="mb-4 rounded-lg border border-destructive/35 bg-destructive/10 px-3.5 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <MetricRow>
          <Metric label="API tests" value={tests.length} />
          <Metric label="Executions" value={runs.length} />
          <Metric label="Latest status" value={latestStatus || "Not run"} />
          <Metric label="Execution engines" value={qualityLab.engines.length || 7} />
        </MetricRow>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[340px_1fr]">
          <Panel title="Test inventory">
            {tests.map((test) => (
              <button
                key={test.id}
                onClick={() => setSelectedTest(test)}
                className={`mb-2.5 flex w-full items-center justify-between rounded-md border bg-card px-3 py-3 text-left transition-colors hover:bg-muted ${
                  selectedTest?.id === test.id ? "border-primary bg-accent shadow-focus" : "border-border"
                }`}
              >
                <span className="text-foreground">{test.name}</span>
                <small className="text-muted-foreground">{test.steps.length} step(s)</small>
              </button>
            ))}
            {!tests.length && <Muted>No tests loaded. Authenticate to populate the inventory.</Muted>}
          </Panel>

          <Panel title="Selected test">
            {selectedTest ? (
              <>
                <h3 className="mb-2 font-display text-base font-semibold text-gray-900">{selectedTest.name}</h3>
                <Json value={selectedTest} />
              </>
            ) : <Muted>No test selected.</Muted>}
          </Panel>
        </div>

        <Panel className="mt-4" title="Latest execution">
          {!latest && <Muted>Execute the sample test to produce a result.</Muted>}
          {latest && (
            <>
              <Badge variant={statusVariant(latestStatus)}>{latestStatus}</Badge>
              {latest.result && <p className="mt-2 text-sm text-muted-foreground">{latest.result.durationMs} ms · {latest.result.steps.length} executed step(s)</p>}
              {(latest.result?.steps || []).map((step) => (
                <div key={step.id} className="mt-3 rounded-lg border border-border bg-gray-50 p-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <strong className="font-semibold text-gray-900">{step.name}</strong>
                    <Badge variant={statusVariant(step.status)}>{step.status}</Badge>
                  </div>
                  <div className="mt-2.5 grid gap-1.5 font-mono text-xs">
                    {(step.assertions || []).map((assertion, index) => (
                      <div key={index} className={assertion.passed ? "text-green-700" : "text-red-700"}>
                        {assertion.type}: {assertion.operator} {String(assertion.expected)} — actual {String(assertion.actual)}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </>
          )}
        </Panel>

        <Panel className="mt-4" id="quality-lab" eyebrow="Milestone 7" title="Multi-engine quality lab"
          description="Configure approved engines and review contract, security, performance, GraphQL, messaging, database, and release-gate evidence. Executions remain asynchronous and tenant isolated.">
          <MetricRow>
            <Metric label="Approved engines" value={qualityLab.engines.length} />
            <Metric label="Contracts" value={qualityLab.contracts.length} />
            <Metric label="Open findings" value={qualityLab.findings.filter((item) => item.status === "OPEN").length} />
            <Metric label="Quality gates" value={qualityLab.gates.length} />
          </MetricRow>
        </Panel>

        <Panel className="mt-4" id="organization-admin" eyebrow="Milestone 8 · Organization admin" title="Region, subscription, usage, and onboarding"
          description="Tenant settings are derived from the authenticated organization. Home-region changes use a controlled migration workflow and never silently cross residency policy.">
          <MetricRow>
            <Metric label="Home region" value={production.regionPolicy?.homeRegionId || "Not assigned"} />
            <Metric label="Plan" value={production.subscription?.planId?.replace("plan-", "") || "Not configured"} />
            <Metric label="Onboarding" value={`${production.onboarding?.completion || 0}%`} />
            <Metric label="Usage meters" value={production.usage.length} />
          </MetricRow>
          <CardGrid>
            <AdminCard title="Organization profile" detail={production.organizationAdmin?.organization?.name || "Unavailable"} />
            <AdminCard title="Users and memberships" detail={`${production.organizationAdmin?.memberships?.length || 0} members · roles tenant-scoped`} />
            <AdminCard title="SSO" detail={production.organizationAdmin?.sso?.enabled ? "OIDC enforcement enabled" : "Not enforced"} />
            <AdminCard title="Service accounts" detail={`${production.organizationAdmin?.serviceAccounts?.length || 0} accounts · hashed expiring tokens`} />
            <AdminCard title="Runners and pools" detail={`${production.organizationAdmin?.runners?.length || 0} runners · ${production.organizationAdmin?.pools?.length || 0} pools`} />
            <AdminCard title="Regions and residency" detail={`${production.regionPolicy?.permittedExecutionRegions?.length || 0} permitted execution regions`} />
            <AdminCard title="Retention and compliance" detail={`${production.organizationAdmin?.retention?.length || 0} policies · ${production.organizationAdmin?.auditCount || 0} audit events`} />
            <AdminCard title="Usage, billing, invoices" detail={`${production.organizationAdmin?.invoices?.length || 0} invoices · ${production.usage.length} usage meters`} />
            <AdminCard title="Support access" detail={`${production.organizationAdmin?.support?.length || 0} customer-authorized requests`} />
            <AdminCard title="AI policy" detail={`${production.organizationAdmin?.aiPolicies?.length || 0} centrally governed policies`} />
          </CardGrid>
        </Panel>

        <Panel className="mt-4" id="platform-admin" eyebrow="Platform administration plane" title="Regional health, incidents, flags, capacity, and recovery"
          description="This panel is visible only when the token has a separate platform role. Production routes are served by a restricted admin deployment and do not inherit project permissions.">
          <MetricRow>
            <Metric label="Regions" value={production.regions.length} />
            <Metric label="Open incidents" value={production.incidents.filter((item) => item.status !== "RESOLVED").length} />
            <Metric label="Operational flags" value={production.flags.length} />
            <Metric label="Cataloged services" value={production.serviceHealth?.services?.length || 0} />
          </MetricRow>
          <CardGrid>
            <AdminCard title="Tenant inventory" detail={`${production.platformAdmin?.tenants || 0} tenants`} />
            <AdminCard title="Regional health" detail={`${production.platformAdmin?.regions?.filter((item) => item.status === "HEALTHY").length || 0}/${production.platformAdmin?.regions?.length || 0} service checks healthy`} />
            <AdminCard title="Subscriptions and billing" detail={`${production.platformAdmin?.reconciliations?.length || 0} recent reconciliation events`} />
            <AdminCard title="Usage anomalies and cost" detail={`${production.platformAdmin?.anomalies?.length || 0} anomalies · ${production.costs.length} aggregates`} />
            <AdminCard title="Provider and engine health" detail={`${production.platformAdmin?.providers?.length || 0} AI providers · ${production.platformAdmin?.engines?.length || 0} engines`} />
            <AdminCard title="Plugin registry" detail={`${production.platformAdmin?.plugins?.length || 0} registered plugins`} />
            <AdminCard title="Incident controls" detail={`${production.platformAdmin?.incidents?.length || 0} open incidents · ${production.platformAdmin?.maintenance?.length || 0} maintenance windows`} />
            <AdminCard title="Support sessions" detail={`${production.platformAdmin?.sessions?.length || 0} active sessions`} />
            <AdminCard title="Licensing" detail={`${production.platformAdmin?.licenses?.length || 0} active offline licenses`} />
            <AdminCard title="Backups and recovery" detail={`${production.backups.filter((item) => item.status === "COMPLETED").length} completed backups`} />
            <AdminCard title="Capacity" detail={`${production.platformAdmin?.capacity?.length || 0} forecasts with upper bounds`} />
            <AdminCard title="Status page" detail={`${Object.keys(production.status?.components || {}).length} public/private components`} />
          </CardGrid>
        </Panel>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel title="Engine registry">
            {qualityLab.engines.map((engine) => (
              <Row key={engine.id} title={engine.name} meta={<Badge variant={engine.enabled ? "success" : "default"}>{engine.enabled ? "enabled" : "disabled"}</Badge>}
                detail={engine.versions?.map((version) => `${version.version} · ${version.protocols.join(", ")}`).join(" | ")} />
            ))}
            {!qualityLab.engines.length && <Muted>No engines are approved for this tenant.</Muted>}
          </Panel>
          <Panel title="Contract catalog & compatibility">
            {qualityLab.contracts.map((contract) => (
              <Row key={contract.id} title={contract.name} meta={contract.type} detail="Publish immutable versions, verify providers, and analyze breaking changes." />
            ))}
            {!qualityLab.contracts.length && <Muted>Import OpenAPI or publish a consumer/provider contract to build the compatibility matrix.</Muted>}
          </Panel>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel title="Security findings & triage" description="Authorized targets only. Production and destructive checks are disabled by default; risk acceptance is audited and permission-gated.">
            {qualityLab.findings.slice(0, 8).map((finding) => (
              <Row key={finding.id} title={finding.title} meta={`${finding.severity} · ${finding.status}`} detail={`${finding.category} · ${finding.owaspReferences?.join(", ")}`} />
            ))}
          </Panel>
          <Panel title="Performance builder & baseline comparison" description="Load profiles enforce virtual-user, duration, request, target, and environment caps. Raw time-series data stays in external metrics storage.">
            {qualityLab.baselines.map((baseline) => (
              <Row key={baseline.id} title={baseline.name} meta="baseline" detail={JSON.stringify(baseline.summary)} />
            ))}
            {!qualityLab.baselines.length && <Muted>No reviewed performance baseline has been promoted.</Muted>}
          </Panel>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel title="GraphQL schema & test builder">
            {qualityLab.graphql.map((schema) => (
              <Row key={schema.id} title={schema.name} meta="versioned" detail={`${schema.endpoint || "Endpoint supplied at execution"} · AI-generated candidates require human review.`} />
            ))}
          </Panel>
          <Panel title="Messaging connections & event workflows">
            {qualityLab.messaging.map((connection) => (
              <Row key={connection.id} title={connection.name} meta={connection.protocol} detail={`${connection.endpoints.join(", ")} · credentials stored as references`} />
            ))}
            {!qualityLab.messaging.length && <Muted>Add a Kafka or RabbitMQ reference to build bounded publish/consume workflows.</Muted>}
          </Panel>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel title="Database connections & approved queries">
            {qualityLab.databases.map((connection) => (
              <Row key={connection.id} title={connection.name} meta={connection.readOnly ? "read only" : "blocked"} detail={`${connection.engine} · SELECT templates only · row and timeout limits enforced`} />
            ))}
          </Panel>
          <Panel title="Quality gates & release profiles">
            {qualityLab.gates.map((gate) => (
              <Row key={gate.id} title={gate.name} meta={gate.releaseProfile || "custom"} detail={`${gate.rules.length} deterministic rule(s) · fail, warn, or pass`} />
            ))}
          </Panel>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel title="Mixed workflow builder" description="Compose bounded HTTP, GraphQL, publish, consume, database, wait, conditional, loop, extract, assert, cleanup, and approved plugin steps in `aqp-test/v2`. Each connection remains a tenant-scoped reference." />
          <Panel title="Plugin administration">
            {qualityLab.plugins.map((plugin) => (
              <Row key={plugin.id} title={plugin.name} meta={plugin.versions?.some((version) => version.approvals?.some((approval) => approval.status === "APPROVED")) ? "approved" : "pending"} detail={`${plugin.capabilities.join(", ")} · signed digest and scan required`} />
            ))}
            {!qualityLab.plugins.length && <Muted>No isolated plugins are approved for this tenant.</Muted>}
          </Panel>
        </div>

        <div id="ai-workspace" className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel title="AI test generation" description="Candidates are schema validated, risk scored, and held for human review. They are never executed or published automatically.">
            <Input aria-label="Natural-language test request" placeholder="Optional: describe the tests you want" value={generationPrompt} onChange={(event) => setGenerationPrompt(event.target.value)} className="mb-3" />
            <Button variant="secondary" onClick={generateCandidate} disabled={busy || !projects[0]}>{busy ? "Queuing…" : "Generate review candidate"}</Button>
            {ai.generation && <Row title={`Generation ${ai.generation.id}`} meta={<Badge variant={statusVariant(ai.generation.status)}>{ai.generation.status}</Badge>} detail="Durably queued · reconnect-safe" />}
            <p className="mt-3 text-sm text-muted-foreground">Pending review: {ai.reviews.filter((item) => item.status === "PENDING_REVIEW").length}</p>
          </Panel>
          <Panel title="Quality intelligence">
            <MetricRow cols={2}>
              <Metric label="Coverage score" value={ai.coverage ? `${Number(ai.coverage.score).toFixed(1)}%` : "Not analyzed"} />
              <Metric label="AI mode" value="Private mock" />
            </MetricRow>
            <p className="mt-3 text-sm text-muted-foreground">Coverage, schema impact, failure hypotheses, and maintenance recommendations preserve evidence links and uncertainty.</p>
          </Panel>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel title="Review queue & comparison">
            {ai.reviews.slice(0, 5).map((item) => (
              <Row key={item.id} title={item.rationale} meta={<Badge variant={statusVariant(item.status)}>{item.status}</Badge>} detail={`Confidence ${Number(item.confidenceScore).toFixed(2)} · risk ${item.riskLevel} · ${item.riskIndicators?.join(", ") || "no indicators"}`} />
            ))}
            {!ai.reviews.length && <Muted>No generated candidates await review.</Muted>}
            {ai.reviewDetail && (
              <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
                <div><h3 className="mb-2 font-display text-base font-semibold text-gray-900">Source snapshot</h3><Json value={ai.reviewDetail.version?.sourceSnapshot} /></div>
                <div><h3 className="mb-2 font-display text-base font-semibold text-gray-900">Generated test v{ai.reviewDetail.currentVersion}</h3><Json value={ai.reviewDetail.version?.testDefinition} /></div>
              </div>
            )}
            {ai.reviewDetail?.reviews?.length > 0 && <p className="mt-3 text-sm text-muted-foreground">Approval history: {ai.reviewDetail.reviews.map((item) => `${item.action} by ${item.reviewerId}`).join(" · ")}</p>}
          </Panel>
          <Panel title="Maintenance & schema impact">
            {ai.maintenance.map((item) => (
              <Row key={item.id} title={item.type} meta={item.severity} detail={item.recommendation} />
            ))}
            {!ai.maintenance.length && <Muted>No reviewed maintenance recommendations. Schema-impact findings appear here after analysis.</Muted>}
          </Panel>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel title="AI provider & policy settings">
            {ai.providers.map((item) => (
              <Row key={item.id} title={item.name} meta={<Badge variant={item.enabled ? "success" : "default"}>{item.enabled ? item.lastHealthStatus || "enabled" : "disabled"}</Badge>} detail={`${item.type} · ${item.region || "region not set"} · credential ${item.credentialReference ? "reference configured" : "not required"}`} />
            ))}
            {ai.policies.map((item) => (
              <Row key={item.id} title={item.name} meta={item.externalAiEnabled ? "external approved" : "external disabled"} detail={`${item.projectId ? "Project override" : "Organization policy"} · human approval required`} />
            ))}
          </Panel>
          <Panel title="AI usage, cost & evaluation">
            <MetricRow>
              <Metric label="Input tokens" value={ai.costs?.inputTokens || 0} />
              <Metric label="Output tokens" value={ai.costs?.outputTokens || 0} />
              <Metric label="Actual cost" value={`$${Number(ai.costs?.actualCost || 0).toFixed(4)}`} />
              <Metric label="Evaluations" value={ai.evaluations.length} />
            </MetricRow>
            {ai.evaluations.slice(0, 5).map((item) => (
              <Row key={item.id} title={item.status} meta={<Badge variant={item.passed === true ? "success" : item.passed === false ? "destructive" : "default"}>{item.passed === true ? "passed" : item.passed === false ? "failed" : "pending"}</Badge>} detail={JSON.stringify(item.metrics)} />
            ))}
          </Panel>
        </div>

        <div id="secrets" className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel title="Secret inventory" description="Reference metadata only. Plaintext is never displayed.">
            {governance.secrets.length ? governance.secrets.map((secret) => (
              <Row key={secret.id} title={secret.name} meta={<Badge variant={statusVariant(secret.status)}>{secret.status}</Badge>} detail={`${secret.referenceUri} · rotation ${secret.rotationDueAt || "not scheduled"}`} />
            )) : <Muted>No approved project secret references.</Muted>}
          </Panel>
          <Panel id="audit" title="Audit & evidence integrity">
            <Badge variant={statusVariant(governance.integrity?.status || "not_verified")}>{governance.integrity?.status || "NOT_VERIFIED"}</Badge>
            <p className="mt-2 text-sm text-muted-foreground">Explore chained events, secret-access history, evidence manifests, artifact hashes, and verification results through the protected APIs.</p>
          </Panel>
        </div>

        <div id="retention" className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel title="Retention policies & legal holds">
            {governance.retention.map((policy) => (
              <Row key={policy.id} title={policy.name} meta={`${policy.retainDays} days`} detail={`${policy.projectId ? "Project override" : "Organization policy"} · ${policy.resourceType}`} />
            ))}
            {!governance.retention.length && <Muted>No tenant retention policies configured.</Muted>}
          </Panel>
          <Panel id="compliance" title="Compliance control mappings" description="Evidence support only—these mappings do not certify compliance.">
            {governance.frameworks.map((framework) => (
              <Row key={framework.id} title={framework.name} meta={framework.version} />
            ))}
          </Panel>
        </div>

        <Panel className="mt-4" title="Data-classification configuration" description="Applies masking, retention, evidence, and future AI-routing handling rules.">
          <MetricRow>
            {governance.classifications.slice(0, 10).map((item) => (
              <Metric key={item.id} label={item.name.replaceAll("_", " ")} value={`L${item.level}`} />
            ))}
          </MetricRow>
        </Panel>
      </main>
    </div>
  );
}
