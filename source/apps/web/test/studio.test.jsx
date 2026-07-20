import { describe, test, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as api from "@/lib/api";

// The Agent Studio: chat (left) → agent transcript, live view (center) → dispatched runs,
// steps/code (right) → the executed test's snapshot.
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("projectId=project-demo") }));

import StudioPage from "@/app/studio/page";

const PROJECTS = [{ id: "project-demo", name: "Demo API Project" }];
const SERVICE_ACCOUNTS = [{ id: "service-agent-demo", name: "Demo Agent Orchestrator" }];
const AGENT_RUN = { id: "ar-1", status: "DONE", trigger: "manual", plan: { planner: "deterministic-suite-v1", testIds: ["sample-get-todo"] }, dispatchedRuns: [{ id: "tr-1", testCaseId: "sample-get-todo", status: "passed", completedAt: new Date().toISOString() }] };
const TEST_RUN = { id: "tr-1", status: "passed", snapshot: { environment: { baseUrl: "https://jsonplaceholder.typicode.com" }, steps: [{ id: "get_todo", name: "Get todo by ID", request: { method: "GET", url: "{{baseUrl}}/todos/1" }, assertions: [{ type: "status", operator: "equals", expected: 200 }] }] } };

function mockApi({ agentRuns = [AGENT_RUN], runDetail = AGENT_RUN, testRun = TEST_RUN } = {}) {
  vi.spyOn(api, "apiFetch").mockImplementation(async (path) => {
    if (path === "/api/projects") return PROJECTS;
    if (path.endsWith("/service-accounts")) return SERVICE_ACCOUNTS;
    if (path.endsWith("/agent-runs")) return agentRuns;
    if (path.startsWith("/api/agent-runs/")) return runDetail;
    if (path.startsWith("/api/test-runs/")) return testRun;
    return [];
  });
}

beforeEach(() => vi.restoreAllMocks());

describe("Agent Studio three-pane cockpit", () => {
  test("chat transcript reflects the agent run lifecycle", async () => {
    mockApi();
    render(<StudioPage />);
    await waitFor(() => expect(screen.getByText(/Planning what to test for Demo API Project/)).toBeVisible());
    expect(screen.getByText(/Selected 1 test using the deterministic-suite-v1/)).toBeVisible();
    expect(screen.getByText(/Run complete — 1\/1 passed/)).toBeVisible();
  });

  test("center live view shows the target URL and the dispatched run", async () => {
    mockApi();
    render(<StudioPage />);
    await waitFor(() => expect(screen.getByText("https://jsonplaceholder.typicode.com")).toBeVisible());
    expect(screen.getByText("sample-get-todo")).toBeVisible();
  });

  test("browser run renders the captured screenshot as the live page", async () => {
    const shot = "data:image/jpeg;base64,/9j/4AAQSkZJRA==";
    const BROWSER_RUN = { id: "tr-1", status: "passed", executionType: "browser", testCaseId: "browser-example", snapshot: { steps: [{ id: "nav", name: "Open example.com", type: "navigate", url: "https://example.com" }] }, result: { status: "passed", screenshot: shot, steps: [{ id: "nav", status: "passed", screenshot: shot }] } };
    vi.spyOn(api, "apiFetch").mockImplementation(async (path) => {
      if (path === "/api/projects") return PROJECTS;
      if (path.endsWith("/service-accounts")) return SERVICE_ACCOUNTS;
      if (path.endsWith("/agent-runs")) return [AGENT_RUN];
      if (path.startsWith("/api/agent-runs/")) return AGENT_RUN;
      if (path.startsWith("/api/test-runs/")) return BROWSER_RUN;
      return [];
    });
    render(<StudioPage />);
    const img = await screen.findByRole("img", { name: /rendered page/i });
    expect(img).toHaveAttribute("src", shot);
    expect(screen.getByText("Browser (headless Chromium)")).toBeVisible();
  });

  test("right pane renders the executed test's steps + assertions", async () => {
    mockApi();
    render(<StudioPage />);
    await waitFor(() => expect(screen.getByText("Get todo by ID")).toBeVisible());
    expect(screen.getByText(/GET \{\{baseUrl\}\}\/todos\/1/)).toBeVisible();
    // The assertion text is split across a <span>, so match on the element's combined text.
    expect(screen.getByText((_, el) => el?.tagName === "LI" && /Assert\s+status\s+equals\s+200/.test(el.textContent.replace(/\s+/g, " ")))).toBeVisible();
  });

  test("export tab shows runnable code the user owns", async () => {
    const EXPORT = { format: "playwright", filename: "get-todo.spec.js", code: "import { test, expect } from \"@playwright/test\";\ntest(\"Get todo\", async ({ request }) => {});" };
    vi.spyOn(api, "apiFetch").mockImplementation(async (path) => {
      if (path === "/api/projects") return PROJECTS;
      if (path.endsWith("/service-accounts")) return SERVICE_ACCOUNTS;
      if (path.endsWith("/agent-runs")) return [AGENT_RUN];
      if (path.startsWith("/api/agent-runs/")) return AGENT_RUN;
      if (path.includes("/export")) return EXPORT;
      if (path.startsWith("/api/test-runs/")) return { ...TEST_RUN, testCaseId: "sample-get-todo" };
      return [];
    });
    render(<StudioPage />);
    await userEvent.click(await screen.findByRole("button", { name: "export" }));
    await waitFor(() => expect(screen.getByText(/@playwright\/test/)).toBeVisible());
    expect(screen.getByRole("button", { name: /Download get-todo\.spec\.js/ })).toBeVisible();
  });

  test("empty state prompts to start a run", async () => {
    mockApi({ agentRuns: [], runDetail: null, testRun: null });
    render(<StudioPage />);
    await waitFor(() => expect(screen.getByText(/Start a run to see the agent plan/i)).toBeVisible());
  });

  test("Start posts an agent run as the agent service account", async () => {
    mockApi({ agentRuns: [], runDetail: null, testRun: null });
    const post = vi.spyOn(api, "apiPost").mockResolvedValue({ id: "new", status: "PLANNING" });
    render(<StudioPage />);
    const button = await screen.findByRole("button", { name: "Start agent run" });
    await userEvent.click(button);
    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/projects/project-demo/agent-runs", { serviceAccountId: "service-agent-demo" }));
  });
});
