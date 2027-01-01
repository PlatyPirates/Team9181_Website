import type { Role } from "@/lib/auth";
import type { IconName } from "@/components/PortalIcon";

export interface PortalApp {
  key: string;
  title: string;
  description: string;
  href: string;
  tag: string;
  icon: IconName;
  color: string;
  roles?: Role[];
  /** Placeholder app, not built yet. Only Leads see it (and its route). */
  soon?: boolean;
}

export const PORTAL_APPS: PortalApp[] = [
  { key: "profile", icon: "profile", title: "Profile",
    description: "Your avatar, contact info, subteams, and family links.",
    href: "/portal/profile", tag: "ME",
    color: "bg-[#e11d48] text-white" },
  { key: "calendar", icon: "calendar", title: "Team Calendar",
    description: "Meetings, build nights, outreach and competitions. RSVP, comment, and subscribe.",
    href: "/portal/calendar", tag: "CAL",
    color: "bg-[#6b1e2a] text-white" },
  { key: "sponsors", icon: "sponsors", title: "Grants & Sponsors",
    description: "Current sponsors, open grants, and the thank-you queue.",
    href: "/portal/sponsors", tag: "GRN",
    color: "bg-[#c9a24b] text-[#3f0f1a]" },
  { key: "inventory", icon: "inventory", title: "Inventory",
    description: "Find any part, see which bin it's in, and what we're low on.",
    href: "/portal/inventory", tag: "INV",
    color: "bg-[#0f766e] text-white" },
  { key: "attendance", icon: "attendance", title: "Attendance / Hours",
    description: "Check in and out, see who's on deck, and track every kind of hours.",
    href: "/portal/attendance", tag: "ATT",
    color: "bg-[#4338ca] text-white" },
  { key: "events", icon: "outreach", title: "Team Events",
    description: "Service, outreach, competitions and parties: sign up, check in, log hours.",
    href: "/portal/events", tag: "EVT",
    color: "bg-[#c2410c] text-white" },
  { key: "scouting", icon: "scouting", title: "Competition",
    description: "Match day, the pit screen, and scouting robots online or offline.",
    href: "/portal/scouting", tag: "CMP",
    color: "bg-[#15803d] text-white" },
  { key: "documentation", icon: "documentation", title: "Documentation",
    description: "Find any team doc, photo or how-to, in Google Drive or written here.",
    href: "/portal/documentation", tag: "DOC",
    color: "bg-[#1e40af] text-white" },
  { key: "training", icon: "training", title: "Training",
    description: "Learn the shop, the code and the robot: modules written by our mentors.",
    href: "/portal/training", tag: "TRN",
    color: "bg-[#b45309] text-white" },
  { key: "tasks", icon: "tasks", title: "Tasks",
    description: "To-do lists, build assignments, and what's blocking progress.",
    href: "/portal/tasks", tag: "TSK",
    color: "bg-[#0891b2] text-white" },
  { key: "checklists", icon: "checklists", title: "Checklists",
    description: "Pack for events, prep the robot and close down the shop, one tick at a time.",
    href: "/portal/checklists", tag: "CHK",
    color: "bg-[#a21caf] text-white" },
  { key: "purchases", icon: "purchase", title: "Purchases",
    description: "Ask for parts, track approvals and orders, and get paid back.",
    href: "/portal/purchases", tag: "BUY",
    color: "bg-[#7c3aed] text-white" },
  { key: "finances", icon: "finances", title: "Finances",
    description: "Where the money comes from and goes: cashflow, budget, and fees.",
    href: "/portal/finances", tag: "FIN",
    color: "bg-[#166534] text-white" },
  { key: "credentials", icon: "credentials", title: "Team Credentials",
    description: "The team's shared accounts, passwords and keys, for the people who need them.",
    href: "/portal/credentials", tag: "KEY",
    color: "bg-[#334155] text-white" },
  // Edits the public pages. Designed, waiting for the go-ahead: design_Docs/Website App Design.md.
  // The key isn't "website" because Settings already uses that for its Website group (lib/settings.ts).
  { key: "webpages", icon: "website", title: "Website",
    description: "Edit the public pages, preview them, and publish.",
    href: "/portal/website", tag: "WEB",
    color: "bg-[#be123c] text-white", soon: true },
  { key: "roster", icon: "roster", title: "Crew Roster",
    description: "Who's on the team, their roles, and how to reach them.",
    href: "/portal/roster", tag: "CRW",
    color: "bg-[#475569] text-white" },
  { key: "settings", icon: "settings", title: "Settings",
    description: "Your alerts and settings from every app, in one place.",
    href: "/portal/settings", tag: "SET",
    color: "bg-[#881337] text-white" },
  { key: "recruiting", icon: "recruiting", title: "Recruiting",
    description: "Join Us submissions from students, mentors, and sponsors.",
    href: "/portal/recruiting", tag: "NEW",
    color: "bg-[#9a3412] text-white",
    roles: ["lead"] },
  { key: "admin", icon: "admin", title: "Admin",
    description: "Approve new members, assign roles, and reset passwords.",
    href: "/portal/admin", tag: "ADM",
    color: "bg-[#1f1210] text-white ring-2 ring-[#c9a24b]",
    roles: ["lead"] },
];

export function visibleApps(role: Role): PortalApp[] {
  return PORTAL_APPS.filter(
    (a) => (!a.roles || a.roles.includes(role)) && (!a.soon || role === "lead"),
  );
}
