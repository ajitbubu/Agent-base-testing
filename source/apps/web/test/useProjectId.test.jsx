import { describe, test, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import * as api from "@/lib/api";

// useProjectId resolves the current project three ways: ?projectId= wins, else the
// first project from /api/projects, else "". Mock the URL param and the fetch.
const searchParams = new URLSearchParams();
vi.mock("next/navigation", () => ({ useSearchParams: () => searchParams }));

import { useProjectId } from "@/hooks/useProjectId";

beforeEach(() => {
  vi.restoreAllMocks();
  for (const k of [...searchParams.keys()]) searchParams.delete(k);
});

describe("useProjectId", () => {
  test("uses ?projectId= when present, ignoring the project list", async () => {
    searchParams.set("projectId", "explicit-project");
    vi.spyOn(api, "apiFetch").mockResolvedValue([{ id: "first-project" }]);
    const { result } = renderHook(() => useProjectId());
    expect(result.current).toBe("explicit-project");
  });

  test("falls back to the first project when no param is set", async () => {
    vi.spyOn(api, "apiFetch").mockResolvedValue([{ id: "first-project" }, { id: "second" }]);
    const { result } = renderHook(() => useProjectId());
    await waitFor(() => expect(result.current).toBe("first-project"));
  });

  test("resolves to empty string when there is no param and no projects", async () => {
    vi.spyOn(api, "apiFetch").mockResolvedValue([]);
    const { result } = renderHook(() => useProjectId());
    await waitFor(() => expect(result.current).toBe(""));
  });
});
