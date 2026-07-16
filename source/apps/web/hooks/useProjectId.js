"use client";

import { useSearchParams } from "next/navigation";
import { useApi } from "@/hooks/useApi";

// Every route reads the current project from ?projectId= (falling back to the first
// project). Centralizes the pattern so routes don't each re-resolve it.
export function useProjectId() {
  const params = useSearchParams();
  const { data: projects } = useApi("/api/projects", { fallback: [] });
  return params.get("projectId") || projects?.[0]?.id || "";
}
