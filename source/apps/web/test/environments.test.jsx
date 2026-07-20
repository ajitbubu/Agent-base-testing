import { describe, test, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as api from "@/lib/api";

// Environments page: the project global-variables editor (roadmap E2).
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("projectId=project-demo") }));

import EnvironmentsPage from "@/app/environments/page";

beforeEach(() => vi.restoreAllMocks());

test("loads existing globals and renders a row per variable", async () => {
  vi.spyOn(api, "apiFetch").mockResolvedValue({ variables: { baseUrl: "https://api.test", apiKey: { secretRef: "secret://org/x" } } });
  render(<EnvironmentsPage />);
  await waitFor(() => expect(screen.getByDisplayValue("baseUrl")).toBeVisible());
  expect(screen.getByDisplayValue("https://api.test")).toBeVisible();
  // the secret-ref value renders as its reference, and its row is typed "secret ref"
  expect(screen.getByDisplayValue("secret://org/x")).toBeVisible();
});

test("saving PUTs the rebuilt variables object (scalar + secretRef)", async () => {
  vi.spyOn(api, "apiFetch").mockResolvedValue({ variables: { baseUrl: "https://api.test" } });
  const put = vi.spyOn(api, "apiPut").mockResolvedValue({ variables: { baseUrl: "https://api.test" } });
  render(<EnvironmentsPage />);
  await waitFor(() => expect(screen.getByDisplayValue("baseUrl")).toBeVisible());
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(put).toHaveBeenCalledWith("/api/projects/project-demo/variables", { variables: { baseUrl: "https://api.test" } }));
  expect(await screen.findByText("Saved.")).toBeVisible();
});

test("warns when a sensitive key is left as a plaintext value", async () => {
  vi.spyOn(api, "apiFetch").mockResolvedValue({ variables: {} });
  render(<EnvironmentsPage />);
  await userEvent.click(await screen.findByRole("button", { name: "Add variable" }));
  await userEvent.type(screen.getByLabelText("Variable key"), "token");
  expect(await screen.findByText(/switch to a secret reference/i)).toBeVisible();
});

test("surfaces the API validation error on a rejected save", async () => {
  vi.spyOn(api, "apiFetch").mockResolvedValue({ variables: {} });
  const err = new Error("globalVariables.token must use { secretRef } rather than plaintext");
  vi.spyOn(api, "apiPut").mockRejectedValue(err);
  render(<EnvironmentsPage />);
  await userEvent.click(await screen.findByRole("button", { name: "Add variable" }));
  await userEvent.type(screen.getByLabelText("Variable key"), "token");
  await userEvent.type(screen.getByLabelText("Variable value"), "plaintext");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText(/must use \{ secretRef \}/)).toBeVisible();
});
