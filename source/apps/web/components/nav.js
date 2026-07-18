import {
  LayoutDashboard, PlayCircle, FlaskConical, Boxes, Server,
  Layers, Sparkles, MonitorPlay, ShieldCheck, Building2, Cog, Settings2,
} from "lucide-react";

// The information architecture: every item is a real route.
export const NAV = [
  { label: "Dashboard", icon: LayoutDashboard, href: "/" },
  { label: "Runs", icon: PlayCircle, href: "/runs" },
  { label: "Test Suites", icon: FlaskConical, href: "/tests" },
  { label: "API Catalog", icon: Boxes, href: "/catalog" },
  { label: "Environments", icon: Server, href: "/environments" },
  { label: "Quality Lab", icon: Layers, href: "/quality-lab" },
  { label: "AI Workspace", icon: Sparkles, href: "/ai" },
  { label: "Studio", icon: MonitorPlay, href: "/studio" },
  { label: "Governance", icon: ShieldCheck, href: "/governance" },
  { label: "Org Admin", icon: Building2, href: "/organization-admin" },
  { label: "Platform Ops", icon: Cog, href: "/platform-admin" },
  { label: "Settings", icon: Settings2, href: "/settings" },
];
