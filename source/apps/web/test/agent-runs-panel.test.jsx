import { describe, test, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as api from "@/lib/api";

// The Autonomous agent runs panel on the AI Workspace: a "run as" picker + Start button,
// a list of runs, and the newest run's dispatched tests.
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("projectId=project-demo"),
}));

import AiWorkspacePage from "@/app/ai/page";

const PROJECTS = [{ id: "project-demo", name: "Demo API Project" }];
const SERVICE_ACCOUNTS = [{ id: "service-agent-demo", name: "Demo Agent Orchestrator" }, { id: "service-ci-demo", name: "Demo CI" }];
const AGENT_RUNS = [{ id: "agentrun-abcdef12", status: "DISPATCHED", trigger: "manual", plan: { planner: "deterministic-suite-v1", testIds: ["t1"] } }];

function mockApi({ agentRuns = [], serviceAccounts = SERVICE_ACCOUNTS, detail = null } = {}) {
  vi.spyOn(api, "apiFetch").mockImplementation(async (path) => {
    if (path === "/api/projects") return PROJECTS;
    if (path.endsWith("/agent-runs")) return agentRuns;
    if (path.endsWith("/service-accounts")) return serviceAccounts;
    if (path.startsWith("/api/agent-runs/")) return detail;
    return []; // reviews, coverage, providers, policies, costs, evaluations, maintenance, ...
  });
}

beforeEach(() => vi.restoreAllMocks());

describe("Autonomous agent runs panel", () => {
  test("renders the picker, the start button, and lists runs", async () => {
    mockApi({ agentRuns: AGENT_RUNS });
    render(<AiWorkspacePage />);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Autonomous agent runs" })).toBeVisible());
    // Picker is populated from /service-accounts and defaults to the agent account.
    const picker = screen.getByRole("combobox", { name: "Agent service account" });
    expect(within(picker).getByRole("option", { name: "Demo Agent Orchestrator" }).selected).toBe(true);
    expect(screen.getByRole("button", { name: "Start agent run" })).toBeEnabled();
    // The run is listed with its status and planner.
    await waitFor(() => expect(screen.getByText(/Run agentrun/i)).toBeVisible());
    expect(screen.getByText("DISPATCHED")).toBeVisible();
    expect(screen.getByText(/deterministic-suite-v1/)).toBeVisible();
  });

  test("empty state prompts the user to start a run", async () => {
    mockApi({ agentRuns: [] });
    render(<AiWorkspacePage />);
    await waitFor(() => expect(screen.getByText(/No agent runs yet/i)).toBeVisible());
  });

  test("Start agent run POSTs with the selected service account", async () => {
    mockApi({ agentRuns: [] });
    const post = vi.spyOn(api, "apiPost").mockResolvedValue({ id: "new-run", status: "PLANNING" });
    render(<AiWorkspacePage />);
    const button = await screen.findByRole("button", { name: "Start agent run" });
    await userEvent.click(button);
    await waitFor(() => expect(post).toHaveBeenCalledWith(
      "/api/projects/project-demo/agent-runs",
      { serviceAccountId: "service-agent-demo" },
    ));
  });

  test("the newest run's dispatched tests are shown", async () => {
    mockApi({ agentRuns: AGENT_RUNS, detail: { ...AGENT_RUNS[0], dispatchedRuns: [{ id: "tr1", testCaseId: "sample-get-todo", status: "passed", completedAt: new Date().toISOString() }] } });
    render(<AiWorkspacePage />);
    await waitFor(() => expect(screen.getByText("Latest run · dispatched tests")).toBeVisible());
    expect(screen.getByText("sample-get-todo")).toBeVisible();
  });
});
