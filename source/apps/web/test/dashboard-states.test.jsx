import { describe, test, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import * as api from "@/lib/api";

// The dashboard gates on three states: authenticated-but-empty → OnboardingHero,
// auth error → credentials card (must NOT masquerade as onboarding), data → hero.
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("projectId=project-demo"),
}));

import Dashboard from "@/app/page";

const PROJECTS = [{ id: "project-demo", name: "Demo API Project" }];
const passedRun = { id: "r1", status: "passed", createdAt: new Date().toISOString(), result: { status: "passed", durationMs: 120, steps: [{}] } };

// Route apiFetch by path so each useApi call in the page gets the right slice.
function mockApi({ tests = [], runs = [], projectsError = null, runsError = null }) {
  vi.spyOn(api, "apiFetch").mockImplementation(async (path) => {
    if (path === "/api/projects") { if (projectsError) throw projectsError; return PROJECTS; }
    if (path.endsWith("/tests")) return tests;
    if (path.endsWith("/runs")) { if (runsError) throw runsError; return runs; }
    if (path === "/api/test-engines") return [];
    return [];
  });
}

beforeEach(() => vi.restoreAllMocks());

describe("Dashboard state gating", () => {
  test("no tests and no runs → onboarding hero, not a fake-empty dashboard", async () => {
    mockApi({ tests: [], runs: [] });
    render(<Dashboard />);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Run your first API test" })).toBeVisible());
    // The KPI/pass-rate hero must be absent in the empty state.
    expect(screen.queryByText(/pass rate · last/i)).toBeNull();
  });

  test("has runs → pass-rate hero, not onboarding", async () => {
    mockApi({ tests: [{ id: "t1" }], runs: [passedRun] });
    render(<Dashboard />);
    await waitFor(() => expect(screen.getByText(/pass rate · last/i)).toBeVisible());
    expect(screen.queryByRole("heading", { name: "Run your first API test" })).toBeNull();
  });

  test("401 → credentials message, NOT the onboarding hero", async () => {
    const unauth = Object.assign(new Error("Request failed (401)"), { status: 401 });
    mockApi({ projectsError: unauth, runsError: unauth });
    render(<Dashboard />);
    await waitFor(() =>
      expect(screen.getByText(/Not authenticated — set a valid dev token/i)).toBeVisible()
    );
    // A 401 must never render onboarding — that would tell a locked-out user their project is empty.
    expect(screen.queryByRole("heading", { name: "Run your first API test" })).toBeNull();
  });
});
