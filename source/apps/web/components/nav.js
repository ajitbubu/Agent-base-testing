import {
  LayoutDashboard, PlayCircle, FlaskConical, Boxes, Server,
  Layers, Sparkles, ShieldCheck, Building2, Cog, Settings2,
} from "lucide-react";

// The target information architecture (11 items). During the strangler migration,
// not-yet-extracted sections point at the /workspace holding pen (with a fragment
// where the old anchor still exists); real routes are wired as each PR lands.
export const NAV = [
  { label: "Dashboard", icon: LayoutDashboard, href: "/" },
  { label: "Runs", icon: PlayCircle, href: "/workspace" },
  { label: "Test Suites", icon: FlaskConical, href: "/workspace" },
  { label: "API Catalog", icon: Boxes, href: "/workspace" },
  { label: "Environments", icon: Server, href: "/workspace" },
  { label: "Quality Lab", icon: Layers, href: "/workspace#quality-lab" },
  { label: "AI Workspace", icon: Sparkles, href: "/workspace#ai-workspace" },
  { label: "Governance", icon: ShieldCheck, href: "/workspace#secrets" },
  { label: "Org Admin", icon: Building2, href: "/organization-admin" },
  { label: "Platform Ops", icon: Cog, href: "/platform-admin" },
  { label: "Settings", icon: Settings2, href: "/workspace" },
];
