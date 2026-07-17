import { describe, test, expect, vi, beforeEach } from "vitest";
import { render, screen, within, act } from "@testing-library/react";
import * as api from "@/lib/api";

// The active-nav logic (isActive → aria-current) lives inside AppShell, so we test
// AppShell rather than a standalone Sidebar. Mock the router hooks and the project
// fetch that ProjectSwitcher fires.
let pathname = "/";
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams("projectId=project-demo"),
  useRouter: () => ({ push: vi.fn() }),
}));

import AppShell from "@/components/app-shell";

function nav() {
  return screen.getByRole("navigation", { name: "Primary" });
}

// AppShell renders synchronously, but ProjectSwitcher fires an async apiFetch that
// setStates after render. Flush that inside act() so it doesn't warn or leak between tests.
async function renderShell() {
  await act(async () => {
    render(<AppShell><div>page</div></AppShell>);
  });
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(api, "apiFetch").mockResolvedValue([{ id: "project-demo", name: "Demo API Project" }]);
});

describe("AppShell active nav state", () => {
  test("marks exactly the Dashboard item aria-current at /", async () => {
    pathname = "/";
    await renderShell();
    const current = within(nav()).getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page");
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveTextContent("Dashboard");
  });

  test("marks the matching item on a sub-route, not Dashboard", async () => {
    pathname = "/runs";
    await renderShell();
    expect(within(nav()).getByRole("link", { name: "Runs" })).toHaveAttribute("aria-current", "page");
    expect(within(nav()).getByRole("link", { name: "Dashboard" })).not.toHaveAttribute("aria-current");
  });

  test("does NOT mark Dashboard active on a non-root route (the / prefix trap)", async () => {
    // "/" would startsWith-match everything if the code were naive; it must exact-match.
    pathname = "/governance";
    await renderShell();
    expect(within(nav()).getByRole("link", { name: "Dashboard" })).not.toHaveAttribute("aria-current");
    expect(within(nav()).getByRole("link", { name: "Governance" })).toHaveAttribute("aria-current", "page");
  });

  test("preserves ?projectId= on every nav link", async () => {
    pathname = "/";
    await renderShell();
    for (const link of within(nav()).getAllByRole("link")) {
      expect(link.getAttribute("href")).toContain("projectId=project-demo");
    }
  });
});
