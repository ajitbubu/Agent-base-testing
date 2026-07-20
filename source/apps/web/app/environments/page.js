"use client";

import { useEffect, useState } from "react";
import { PageHeader, Panel, Muted, ErrorBanner } from "@/components/console";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useProjectId } from "@/hooks/useProjectId";
import { useApi } from "@/hooks/useApi";
import { apiPut } from "@/lib/api";

// Project global variables (roadmap E2). These are merged BENEATH each run's own
// variables at execution time (a per-run value overrides a global of the same name).
// Sensitive values are stored as secret references, never plaintext.
const SENSITIVE = /(password|secret|token|credential|api.?key)/i;

// The API stores each value as either a plain scalar or a { secretRef } object.
// The editor flattens that into rows of { key, kind, value } and rebuilds on save.
function toRows(variables) {
  return Object.entries(variables || {}).map(([key, value]) => (
    value && typeof value === "object" && typeof value.secretRef === "string"
      ? { key, kind: "secret", value: value.secretRef }
      : { key, kind: "value", value: value == null ? "" : String(value) }
  ));
}

function toVariables(rows) {
  const out = {};
  for (const row of rows) {
    const key = row.key.trim();
    if (!key) continue;
    out[key] = row.kind === "secret" ? { secretRef: row.value.trim() } : row.value;
  }
  return out;
}

export default function EnvironmentsPage() {
  const projectId = useProjectId();
  const { data, loading, error, reload } = useApi(projectId ? `/api/projects/${projectId}/variables` : null, { fallback: { variables: {} }, enabled: !!projectId });

  const [rows, setRows] = useState([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saved, setSaved] = useState(false);

  // Reset the editor whenever the loaded variables change (project switch / reload).
  useEffect(() => { setRows(toRows(data?.variables)); setSaved(false); setSaveError(""); }, [data]);

  const setRow = (i, patch) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const addRow = () => setRows((rs) => [...rs, { key: "", kind: "value", value: "" }]);
  const removeRow = (i) => setRows((rs) => rs.filter((_, j) => j !== i));

  async function save() {
    if (!projectId) return;
    setSaving(true); setSaveError(""); setSaved(false);
    try {
      const result = await apiPut(`/api/projects/${projectId}/variables`, { variables: toVariables(rows) });
      setRows(toRows(result.variables));
      setSaved(true);
      reload();
    } catch (e) { setSaveError(e.message); } finally { setSaving(false); }
  }

  if (!projectId) {
    return (
      <>
        <PageHeader eyebrow="Configuration" title="Environments" description="Project-scoped variables and secret references that every run inherits." />
        <Panel title="Global variables"><Muted>Select a project to manage its variables.</Muted></Panel>
      </>
    );
  }

  return (
    <>
      <PageHeader eyebrow="Configuration" title="Environments" description="Project-scoped variables and secret references that every run inherits." />
      <Panel
        title="Global variables"
        description="Merged into every run beneath its own variables — a per-run value always overrides a global. Reference them in test steps as {{key}}. Sensitive values must be secret references, never plaintext."
      >
        {error && <ErrorBanner>Could not load variables: {error.message}</ErrorBanner>}
        {saveError && <ErrorBanner>{saveError}</ErrorBanner>}
        {loading && <Muted>Loading…</Muted>}

        {!loading && (
          <div className="mt-3 space-y-2">
            {rows.length === 0 && <Muted>No global variables yet. Add one below.</Muted>}
            {rows.map((row, i) => {
              const sensitiveMismatch = row.kind === "value" && SENSITIVE.test(row.key);
              return (
                <div key={i} className="flex flex-col gap-2 rounded-lg border border-border bg-gray-50 p-3 sm:flex-row sm:items-start">
                  <div className="flex-1">
                    <Input placeholder="key (e.g. baseUrl)" value={row.key} onChange={(e) => setRow(i, { key: e.target.value })} aria-label="Variable key" />
                    {sensitiveMismatch && <p className="mt-1 text-xs text-red-700">Looks sensitive — switch to a secret reference (plaintext will be rejected).</p>}
                  </div>
                  <select
                    className="h-10 rounded-md border border-input bg-card px-2 text-sm text-foreground"
                    value={row.kind}
                    onChange={(e) => setRow(i, { kind: e.target.value })}
                    aria-label="Variable type"
                  >
                    <option value="value">value</option>
                    <option value="secret">secret ref</option>
                  </select>
                  <div className="flex-[2]">
                    <Input
                      placeholder={row.kind === "secret" ? "secret://organization/…" : "value"}
                      value={row.value}
                      onChange={(e) => setRow(i, { value: e.target.value })}
                      aria-label="Variable value"
                      className="font-mono text-xs"
                    />
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => removeRow(i)} aria-label="Remove variable">Remove</Button>
                </div>
              );
            })}

            <div className="flex items-center gap-2 pt-1">
              <Button variant="outline" size="sm" onClick={addRow}>Add variable</Button>
              <Button size="sm" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
              {saved && <span className="text-sm text-brand-600">Saved.</span>}
            </div>
          </div>
        )}
      </Panel>
    </>
  );
}
