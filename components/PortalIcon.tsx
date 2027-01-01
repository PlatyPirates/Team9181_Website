import type React from "react";
import type { SVGProps } from "react";

export type IconName = "calendar" | "sponsors" | "inventory" | "attendance" | "outreach" | "roster" | "admin" | "scouting" | "documentation" | "training" | "profile" | "tasks" | "purchase" | "settings" | "website" | "recruiting" | "finances" | "dashboard" | "credentials" | "checklists";

const base = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

function Calendar(p: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base} {...p}>
      <rect x="3" y="4.5" width="18" height="16.5" rx="2" />
      <path d="M3 9h18" />
      <path d="M8 3v3" />
      <path d="M16 3v3" />
      <circle cx="8" cy="14" r="1" />
      <circle cx="12" cy="14" r="1" />
      <circle cx="16" cy="14" r="1" />
    </svg>
  );
}

function Sponsors(p: SVGProps<SVGSVGElement>) {
  // Trophy / award
  return (
    <svg {...base} {...p}>
      <path d="M7 4h10v3a5 5 0 0 1-10 0V4z" />
      <path d="M7 6H4a2 2 0 0 0 0 4h3" />
      <path d="M17 6h3a2 2 0 0 1 0 4h-3" />
      <path d="M9 15h6l-.5 3h-5L9 15z" />
      <path d="M8 20h8" />
    </svg>
  );
}

function Inventory(p: SVGProps<SVGSVGElement>) {
  // Box / crate
  return (
    <svg {...base} {...p}>
      <path d="M3 7.5 12 3l9 4.5v9L12 21 3 16.5v-9z" />
      <path d="M3 7.5 12 12l9-4.5" />
      <path d="M12 12v9" />
      <path d="M7.5 5.25 16.5 9.75" />
    </svg>
  );
}

function Attendance(p: SVGProps<SVGSVGElement>) {
  // Clipboard with checkmark
  return (
    <svg {...base} {...p}>
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 3h6v3H9z" />
      <path d="m9 13 2.2 2.2L15.5 11" />
    </svg>
  );
}

function Outreach(p: SVGProps<SVGSVGElement>) {
  // Hand-heart
  return (
    <svg {...base} {...p}>
      <path d="M12 20s-6-3.5-6-9a3.5 3.5 0 0 1 6-2.45A3.5 3.5 0 0 1 18 11c0 5.5-6 9-6 9z" />
      <path d="m8 14-3 3 1.5 1.5" opacity=".7" />
    </svg>
  );
}

function Roster(p: SVGProps<SVGSVGElement>) {
  // Three users
  return (
    <svg {...base} {...p}>
      <circle cx="9" cy="9" r="3" />
      <circle cx="17" cy="10" r="2.2" />
      <path d="M3 20c0-3 3-5 6-5s6 2 6 5" />
      <path d="M15 20c0-2 1.5-3.5 4-3.5s4 1.5 4 3.5" opacity=".9" />
    </svg>
  );
}

function Admin(p: SVGProps<SVGSVGElement>) {
  // Shield / lock
  return (
    <svg {...base} {...p}>
      <path d="M12 3 4 6v6c0 4.5 3 7.5 8 9 5-1.5 8-4.5 8-9V6l-8-3z" />
      <path d="M10.5 12.5 12 14l2.5-2.5" />
    </svg>
  );
}


function Scouting(p: SVGProps<SVGSVGElement>) {
  // Binoculars
  return (
    <svg {...base} {...p}>
      <path d="M6 7h3l1 2h4l1-2h3l2 10a3 3 0 0 1-6 .5l-1-4h-2l-1 4A3 3 0 0 1 4 17L6 7z" />
      <path d="M10 9h4" />
    </svg>
  );
}

function Documentation(p: SVGProps<SVGSVGElement>) {
  // Document with lines
  return (
    <svg {...base} {...p}>
      <path d="M7 3h7l5 5v13H7z" />
      <path d="M14 3v5h5" />
      <path d="M9 13h7" />
      <path d="M9 17h5" />
    </svg>
  );
}

function Training(p: SVGProps<SVGSVGElement>) {
  // Graduation cap
  return (
    <svg {...base} {...p}>
      <path d="M3 9 12 5l9 4-9 4-9-4z" />
      <path d="M7 11v4c0 1.5 2.5 3 5 3s5-1.5 5-3v-4" />
      <path d="M21 9v4" />
    </svg>
  );
}


function Profile(p: SVGProps<SVGSVGElement>) {
  // User head + shoulders
  return (
    <svg {...base} {...p}>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5" />
    </svg>
  );
}

function Tasks(p: SVGProps<SVGSVGElement>) {
  // Checklist
  return (
    <svg {...base} {...p}>
      <path d="m4 7 2 2 3-3" />
      <path d="m4 14 2 2 3-3" />
      <path d="M12 8h8" />
      <path d="M12 15h8" />
      <path d="M12 19h5" />
    </svg>
  );
}

function Purchase(p: SVGProps<SVGSVGElement>) {
  // Shopping cart
  return (
    <svg {...base} {...p}>
      <path d="M3 4h2l2.6 11.2a2 2 0 0 0 2 1.6h7a2 2 0 0 0 2-1.6L21 8H6" />
      <circle cx="9.5" cy="20" r="1.3" />
      <circle cx="17" cy="20" r="1.3" />
    </svg>
  );
}

function Settings(p: SVGProps<SVGSVGElement>) {
  // Sliders
  return (
    <svg {...base} {...p}>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </svg>
  );
}

function Website(p: SVGProps<SVGSVGElement>) {
  // Globe: the public website's settings, inside the Settings app
  return (
    <svg {...base} {...p}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M12 3c3 3 3 15 0 18" />
      <path d="M12 3c-3 3-3 15 0 18" />
    </svg>
  );
}

function Recruiting(p: SVGProps<SVGSVGElement>) {
  // Envelope with a plus: incoming applications
  return (
    <svg {...base} {...p}>
      <rect x="2.5" y="5" width="15" height="12" rx="2" />
      <path d="m2.5 7 7.5 5 7.5-5" />
      <path d="M20 13v6" />
      <path d="M17 16h6" />
    </svg>
  );
}

function Finances(p: SVGProps<SVGSVGElement>) {
  // Ledger with a rising bar chart
  return (
    <svg {...base} {...p}>
      <path d="M3 3v18h18" />
      <path d="M7 16v-3" />
      <path d="M11 16v-6" />
      <path d="M15 16v-4" />
      <path d="M19 16V7" />
    </svg>
  );
}

function Dashboard(p: SVGProps<SVGSVGElement>) {
  // Tiles of different sizes
  return (
    <svg {...base} {...p}>
      <rect x="3.5" y="3.5" width="7.5" height="10" rx="1.5" />
      <rect x="14" y="3.5" width="6.5" height="5.5" rx="1.5" />
      <rect x="14" y="12" width="6.5" height="8.5" rx="1.5" />
      <rect x="3.5" y="16.5" width="7.5" height="4" rx="1.5" />
    </svg>
  );
}

function Credentials(p: SVGProps<SVGSVGElement>) {
  // Key
  return (
    <svg {...base} {...p}>
      <circle cx="7.5" cy="15.5" r="4.5" />
      <path d="m10.8 12.2 9.2-9.2" />
      <path d="m15.5 7.5 3.5 3.5" />
      <path d="m18.5 4.5 2 2" />
    </svg>
  );
}

function Checklists(p: SVGProps<SVGSVGElement>) {
  // Clipboard with a list
  return (
    <svg {...base} {...p}>
      <rect x="4.5" y="4" width="15" height="17" rx="2" />
      <path d="M9 2.5h6v3H9z" />
      <path d="m7.5 11 1.2 1.2 2-2.2" />
      <path d="m7.5 16 1.2 1.2 2-2.2" />
      <path d="M13.5 11.5h3" />
      <path d="M13.5 16.5h3" />
    </svg>
  );
}
const MAP: Record<IconName, (p: SVGProps<SVGSVGElement>) => React.ReactElement> = {
  calendar: Calendar,
  dashboard: Dashboard,
  sponsors: Sponsors,
  inventory: Inventory,
  attendance: Attendance,
  outreach: Outreach,
  roster: Roster,
  admin: Admin,
  scouting: Scouting,
  documentation: Documentation,
  training: Training,
  profile: Profile,
  tasks: Tasks,
  purchase: Purchase,
  settings: Settings,
  website: Website,
  recruiting: Recruiting,
  finances: Finances,
  credentials: Credentials,
  checklists: Checklists,
};

export default function PortalIcon({ name, className }: { name: IconName; className?: string }) {
  const Cmp = MAP[name];
  return <Cmp className={className} aria-hidden focusable="false" />;
}
