import { describe, test, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import * as api from "@/lib/api";
import { useApi } from "@/hooks/useApi";

// Mock at the apiFetch seam, never global.fetch — that's the boundary lib/api owns.
beforeEach(() => vi.restoreAllMocks());

describe("useApi", () => {
  test("loading → data on success", async () => {
    vi.spyOn(api, "apiFetch").mockResolvedValue([{ id: "p1" }]);
    const { result } = renderHook(() => useApi("/api/projects"));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toEqual([{ id: "p1" }]);
    expect(result.current.error).toBeNull();
  });

  test("ok=false → error, and data falls back to the provided fallback", async () => {
    vi.spyOn(api, "apiFetch").mockRejectedValue(Object.assign(new Error("Request failed (401)"), { status: 401 }));
    const { result } = renderHook(() => useApi("/api/projects", { fallback: [] }));
    await waitFor(() => expect(result.current.error).toBeTruthy());
    expect(result.current.error.status).toBe(401);
    expect(result.current.data).toEqual([]); // fallback preserved, not left as stale/undefined
    expect(result.current.loading).toBe(false);
  });

  test("enabled:false holds off — never fetches, not loading", () => {
    const spy = vi.spyOn(api, "apiFetch");
    const { result } = renderHook(() => useApi("/api/x", { enabled: false }));
    expect(result.current.loading).toBe(false);
    expect(spy).not.toHaveBeenCalled();
  });

  test("null path holds off — never fetches", () => {
    const spy = vi.spyOn(api, "apiFetch");
    const { result } = renderHook(() => useApi(null));
    expect(result.current.loading).toBe(false);
    expect(spy).not.toHaveBeenCalled();
  });

  test("aborts the in-flight request on unmount and swallows AbortError", async () => {
    let sawAbort = false;
    vi.spyOn(api, "apiFetch").mockImplementation(
      (_path, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            sawAbort = true;
            reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
          });
        })
    );
    const { result, unmount } = renderHook(() => useApi("/api/slow"));
    expect(result.current.loading).toBe(true);
    unmount();
    await waitFor(() => expect(sawAbort).toBe(true));
    // No error surfaced — AbortError is expected teardown, not a failure.
    expect(result.current.error).toBeNull();
  });

  test("reload re-runs the fetch", async () => {
    const spy = vi.spyOn(api, "apiFetch").mockResolvedValue({ ok: true });
    const { result } = renderHook(() => useApi("/api/thing"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(spy).toHaveBeenCalledTimes(1);
    await act(async () => { result.current.reload(); });
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
  });
});
