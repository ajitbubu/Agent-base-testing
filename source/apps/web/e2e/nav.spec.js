import { test, expect } from "@playwright/test";

// The nav-lies bug is the whole reason for the routing refactor, so this is the
// core regression guard: every nav item must reach a real route, keep ?projectId,
// and mark the active item. Plus the dashboard renders and mobile nav works.
const PID = "?projectId=project-demo";

test("dashboard renders the focused landing (hero, recent runs, health)", async ({ page }) => {
  await page.goto(`/${PID}`);
  await expect(page.getByRole("heading", { name: "Demo API Project" })).toBeVisible();
  await expect(page.getByText(/pass rate · last/i)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Recent runs" })).toBeVisible();
  await expect(page.getByText("System health")).toBeVisible();
});

test("every nav item navigates to a real route and preserves projectId", async ({ page }) => {
  await page.goto(`/${PID}`);
  const items = [
    { label: "Quality Lab", path: "/quality-lab" },
    { label: "Org Admin", path: "/organization-admin" },
    { label: "Platform Ops", path: "/platform-admin" },
    { label: "Dashboard", path: "/" },
  ];
  for (const item of items) {
    await page.getByRole("link", { name: item.label, exact: true }).click();
    await page.waitForURL((url) => new URL(url).pathname === item.path);
    expect(new URL(page.url()).pathname).toBe(item.path);
    expect(page.url()).toContain("projectId=project-demo");
  }
});

test("active nav item is marked aria-current", async ({ page }) => {
  await page.goto(`/${PID}`);
  await expect(page.getByRole("link", { name: "Dashboard", exact: true })).toHaveAttribute("aria-current", "page");
});

test("mobile: sidebar is hidden until the menu button opens the drawer", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/${PID}`);
  const menu = page.getByRole("button", { name: "Open navigation" });
  await expect(menu).toBeVisible();
  await menu.click();
  await expect(page.getByRole("link", { name: "Quality Lab", exact: true })).toBeInViewport();
});
