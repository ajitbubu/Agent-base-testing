"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

// useApi(path) -> { data, loading, error, reload }.
// Centralizes the fetch + res.ok + JSON + loading/error state so routes don't
// hand-roll it. Pass enabled:false (e.g. while projectId is unknown) to hold off.
export function useApi(path, { fallback = null, enabled = true } = {}) {
  const [data, setData] = useState(fallback);
  const [loading, setLoading] = useState(Boolean(enabled && path));
  const [error, setError] = useState(null);

  const run = useCallback(
    async (signal) => {
      if (!enabled || !path) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        setData(await apiFetch(path, { signal }));
      } catch (err) {
        if (err.name !== "AbortError") {
          setError(err);
          setData(fallback);
        }
      } finally {
        setLoading(false);
      }
    },
    // fallback is intentionally excluded — it's a default value, not a trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [path, enabled]
  );

  useEffect(() => {
    const controller = new AbortController();
    run(controller.signal);
    return () => controller.abort();
  }, [run]);

  return { data, loading, error, reload: () => run() };
}
