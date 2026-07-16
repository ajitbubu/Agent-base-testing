import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export function statusVariant(status) {
  const s = String(status || "").toLowerCase();
  if (["passed", "verified", "completed", "approved", "healthy", "resolved", "online", "operational", "enabled", "active"].includes(s)) return "success";
  if (["failed", "dead_lettered", "timed_out", "invalid", "error", "not_verified", "offline", "critical", "major_outage", "partial_outage"].includes(s)) return "destructive";
  if (["queued", "running", "retrying", "assigned", "pending_review", "draining", "degraded", "in_progress", "scheduled", "maintenance"].includes(s)) return "warning";
  return "default";
}

export function PageMain({ children }) {
  // AppShell (layout.js) now owns the outer <main> + padding, so PageMain is a
  // passthrough — pages using it don't nest a second <main> or double the padding.
  return <>{children}</>;
}

export function PageHeader({ eyebrow, title, description, action }) {
  return (
    <header className="mb-7 flex items-center justify-between gap-5">
      <div>
        {eyebrow && <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-brand-600">{eyebrow}</p>}
        <h1 className="mb-2 mt-1 font-display text-3xl font-semibold tracking-tight text-gray-900">{title}</h1>
        {description && <p className="text-muted-foreground">{description}</p>}
      </div>
      {action}
    </header>
  );
}

export function ErrorBanner({ children }) {
  return (
    <div className="mb-4 rounded-lg border border-destructive/35 bg-destructive/10 px-3.5 py-3 text-sm text-red-700">
      {children}
    </div>
  );
}

export function Panel({ id, eyebrow, title, description, children, className = "" }) {
  return (
    <Card id={id} className={className}>
      <CardHeader>
        {eyebrow && <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-brand-600">{eyebrow}</p>}
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      {children && <CardContent>{children}</CardContent>}
    </Card>
  );
}

export function MetricRow({ children, cols = 4 }) {
  const colClass = cols === 2 ? "sm:grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-4";
  return <div className={`mb-4 grid grid-cols-1 gap-3.5 ${colClass}`}>{children}</div>;
}

export function Metric({ label, value }) {
  return (
    <Card className="p-4">
      <div className="grid gap-1.5">
        <span className="text-[13px] text-muted-foreground">{label}</span>
        <strong className="font-display text-2xl font-semibold capitalize text-gray-900">{value}</strong>
      </div>
    </Card>
  );
}

export function CardGrid({ children }) {
  return <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">{children}</div>;
}

export function Row({ title, meta, detail }) {
  return (
    <div className="mt-3 rounded-lg border border-border bg-gray-50 p-3.5">
      <div className="flex items-start justify-between gap-3">
        <strong className="font-semibold text-gray-900">{title}</strong>
        {meta != null && (typeof meta === "string" || typeof meta === "number"
          ? <span className="shrink-0 text-[11px] font-semibold uppercase text-muted-foreground">{meta}</span>
          : <span className="shrink-0">{meta}</span>)}
      </div>
      {detail != null && <small className="mt-1 block text-sm text-muted-foreground">{detail}</small>}
    </div>
  );
}

export function AdminCard({ title, detail }) {
  return (
    <div className="rounded-lg border border-border bg-gray-50 p-3.5">
      <strong className="font-semibold text-gray-900">{title}</strong>
      <small className="mt-1 block text-sm text-muted-foreground">{detail}</small>
    </div>
  );
}

export function Muted({ children }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

export function Json({ value }) {
  return (
    <pre className="max-h-[410px] overflow-auto rounded-md border border-border bg-gray-100 p-3.5 font-mono text-xs leading-relaxed text-gray-700">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

export function StatusBadge({ status, children }) {
  return <Badge variant={statusVariant(status)}>{children ?? status}</Badge>;
}
