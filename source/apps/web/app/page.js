"use client";

import { useEffect, useState } from "react";

const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

export default function Home() {
  const [projects, setProjects] = useState([]);
  const [tests, setTests] = useState([]);
  const [runs, setRuns] = useState([]);
  const [selectedTest, setSelectedTest] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    setError("");
    try {
      const projectResponse = await fetch(`${apiUrl}/api/projects`);
      const projectData = await projectResponse.json();
      setProjects(projectData);
      if (projectData[0]) {
        const [testResponse, runResponse] = await Promise.all([
          fetch(`${apiUrl}/api/projects/${projectData[0].id}/tests`),
          fetch(`${apiUrl}/api/projects/${projectData[0].id}/runs`)
        ]);
        const testData = await testResponse.json();
        setTests(testData);
        setSelectedTest(testData[0] || null);
        setRuns(await runResponse.json());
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
        headers: { "Content-Type": "application/json" },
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

  const latest = runs[0];

  return (
    <main className="shell">
      <aside className="sidebar">
        <div className="brand">AQP</div>
        <nav>
          <a className="active">Dashboard</a>
          <a>API Catalog</a>
          <a>Test Suites</a>
          <a>Environments</a>
          <a>Runs</a>
          <a>AI Copilot</a>
          <a>Settings</a>
        </nav>
      </aside>

      <section className="content">
        <header>
          <div>
            <p className="eyebrow">API QUALITY PLATFORM</p>
            <h1>{projects[0]?.name || "Loading project..."}</h1>
            <p className="muted">Design, execute, and govern API tests from one control plane.</p>
          </div>
          <button onClick={execute} disabled={!selectedTest || busy}>
            {busy ? "Executing…" : "Run selected test"}
          </button>
        </header>

        {error && <div className="error">{error}</div>}

        <div className="metrics">
          <Metric label="API tests" value={tests.length} />
          <Metric label="Executions" value={runs.length} />
          <Metric label="Latest status" value={latest?.result?.status || "Not run"} />
          <Metric label="Execution engine" value="HTTP worker" />
        </div>

        <div className="grid">
          <section className="panel">
            <h2>Test inventory</h2>
            {tests.map((test) => (
              <button
                key={test.id}
                className={`testItem ${selectedTest?.id === test.id ? "selected" : ""}`}
                onClick={() => setSelectedTest(test)}
              >
                <span>{test.name}</span>
                <small>{test.steps.length} step(s)</small>
              </button>
            ))}
          </section>

          <section className="panel">
            <h2>Selected test</h2>
            {selectedTest ? (
              <>
                <h3>{selectedTest.name}</h3>
                <pre>{JSON.stringify(selectedTest, null, 2)}</pre>
              </>
            ) : <p className="muted">No test selected.</p>}
          </section>
        </div>

        <section className="panel runPanel">
          <h2>Latest execution</h2>
          {!latest && <p className="muted">Execute the sample test to produce a result.</p>}
          {latest && (
            <>
              <div className={`status ${latest.result.status}`}>{latest.result.status}</div>
              <p className="muted">{latest.result.durationMs} ms · {latest.result.steps.length} executed step(s)</p>
              {latest.result.steps.map((step) => (
                <div className="step" key={step.id}>
                  <strong>{step.name}</strong>
                  <span>{step.status}</span>
                  <div className="assertions">
                    {(step.assertions || []).map((assertion, index) => (
                      <div key={index} className={assertion.passed ? "ok" : "bad"}>
                        {assertion.type}: {assertion.operator} {String(assertion.expected)} — actual {String(assertion.actual)}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </>
          )}
        </section>
      </section>
    </main>
  );
}

function Metric({ label, value }) {
  return <div className="metric"><span>{label}</span><strong>{value}</strong></div>;
}
