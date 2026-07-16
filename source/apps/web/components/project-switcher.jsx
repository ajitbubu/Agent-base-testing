"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useApi } from "@/hooks/useApi";

// The current project lives in the URL (?projectId=). Every route reads it from
// there, so selection is bookmarkable and survives refresh. A native <select>
// keeps it keyboard-operable and accessible without a custom dropdown.
export function ProjectSwitcher() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { data: projects } = useApi("/api/projects", { fallback: [] });
  const list = projects || [];
  const current = params.get("projectId") || list[0]?.id || "";

  function select(id) {
    const next = new URLSearchParams(params);
    next.set("projectId", id);
    router.push(`${pathname}?${next.toString()}`);
  }

  return (
    <label className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1.5 text-sm text-muted-foreground shadow-xs">
      <span>Project</span>
      <select
        aria-label="Select project"
        value={current}
        onChange={(e) => select(e.target.value)}
        className="max-w-[180px] cursor-pointer bg-transparent font-semibold text-foreground focus:outline-none"
      >
        {list.length === 0 && <option value="">Loading…</option>}
        {list.map((p) => (
          <option key={p.id} value={p.id}>{p.name}</option>
        ))}
      </select>
    </label>
  );
}
