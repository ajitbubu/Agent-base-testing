import { test, expect } from "@playwright/test";

// Guards the exact failure a live dev-token expiry produces: the app must show a
// "set a valid token" message, not a crash, a blank screen, or a fake-empty
// dashboard that tells a locked-out user their project has no data.
// Force the 401 with route interception so a healthy backend still exercises it.

test("an expired/invalid token shows the credentials message, not a blank or crashed page", async ({ page }) => {
  await page.route("**/api/**", (route) =>
    route.fulfill({ status: 401, contentType: "application/json", body: '{"error":"unauthorized"}' })
  );
  await page.goto("/?projectId=project-demo");

  await expect(page.getByText(/set a valid dev token/i)).toBeVisible();
  // A 401 must never render the onboarding hero — that would misreport "locked out" as "empty project".
  await expect(page.getByRole("heading", { name: "Run your first API test" })).toHaveCount(0);
  // Retry affordance is present so the user has a way forward once the token is fixed.
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
});

test("recovers when the token starts working: Retry loads the dashboard", async ({ page }) => {
  let unauthorized = true;
  await page.route("**/api/**", (route) =>
    unauthorized
      ? route.fulfill({ status: 401, contentType: "application/json", body: '{"error":"unauthorized"}' })
      : route.continue()
  );
  await page.goto("/?projectId=project-demo");
  await expect(page.getByText(/set a valid dev token/i)).toBeVisible();

  unauthorized = false; // token now valid — real backend answers
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("heading", { name: "Demo API Project" })).toBeVisible();
  await expect(page.getByText(/set a valid dev token/i)).toHaveCount(0);
});
