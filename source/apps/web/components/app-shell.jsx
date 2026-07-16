"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Menu, X } from "lucide-react";
import { NAV } from "@/components/nav";
import { ProjectSwitcher } from "@/components/project-switcher";

// Shared chrome for every route: the navy sidebar (real Next <Link> navigation with
// active state), a mobile slide-in drawer, a slim top bar with the project switcher,
// and the routed page content in <main>. This is what makes the nav actually navigate.
export default function AppShell({ children }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const params = useSearchParams();
  const qs = params.get("projectId") ? `?projectId=${params.get("projectId")}` : "";

  const routeOf = (href) => href.split("#")[0].split("?")[0];
  const isActive = (href) => {
    const p = routeOf(href);
    return p === "/" ? pathname === "/" : pathname === p || pathname.startsWith(p + "/");
  };
  const linkHref = (href) => {
    const [path, frag] = href.split("#");
    return `${path}${qs}${frag ? "#" + frag : ""}`;
  };

  return (
    <div className="grid min-h-screen grid-cols-1 md:grid-cols-[248px_1fr]">
      {open && (
        <div className="fixed inset-0 z-40 bg-gray-900/50 md:hidden" onClick={() => setOpen(false)} aria-hidden="true" />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 transform overflow-y-auto bg-sidebar px-4 py-6 text-sidebar-foreground transition-transform duration-200 ease-out md:static md:z-auto md:w-auto md:translate-x-0 ${open ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div className="mb-8 flex items-center justify-between">
          <Link href={linkHref("/")} onClick={() => setOpen(false)} className="flex h-11 w-11 items-center justify-center rounded-lg bg-sidebar-primary font-display text-lg font-bold tracking-tight text-primary-foreground shadow-sm no-underline">
            AQP
          </Link>
          <button className="rounded-md p-1.5 text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent/60 hover:text-white md:hidden" onClick={() => setOpen(false)} aria-label="Close navigation">
            <X className="h-5 w-5" />
          </button>
        </div>
        <nav className="grid gap-1" aria-label="Primary">
          {NAV.map(({ label, icon: Icon, href }) => (
            <Link
              key={label}
              href={linkHref(href)}
              onClick={() => setOpen(false)}
              aria-current={isActive(href) ? "page" : undefined}
              className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium no-underline transition-colors ${
                isActive(href) ? "bg-sidebar-accent text-white" : "text-sidebar-foreground/65 hover:bg-sidebar-accent/60 hover:text-white"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" strokeWidth={2} />
              <span>{label}</span>
            </Link>
          ))}
        </nav>
      </aside>

      <div className="flex min-h-screen flex-col">
        <header className="flex items-center gap-3 border-b border-border bg-card px-4 py-2.5 md:px-8">
          <button className="rounded-md border border-border bg-card p-2 text-foreground shadow-xs transition-colors hover:bg-muted md:hidden" onClick={() => setOpen(true)} aria-label="Open navigation">
            <Menu className="h-5 w-5" />
          </button>
          <span className="font-display text-sm font-semibold text-gray-900 md:hidden">API Quality Platform</span>
          <div className="ml-auto"><ProjectSwitcher /></div>
        </header>
        <main className="mx-auto w-full max-w-[1500px] flex-1 p-6 md:p-8">{children}</main>
      </div>
    </div>
  );
}
