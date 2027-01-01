// The pages with their own short address, listed on /portal/links. Add a line here when a new one is made.
export interface ShortLink {
  path: string;
  title: string;
  what: string;
  /** Key in lib/portal-apps.ts: only people who can open that app see the link. */
  app: string;
  /** Where a screen gets its code, or is set up. */
  setup?: { href: string; label: string };
}

export const SHORT_LINKS: { title: string; sub: string; links: ShortLink[] }[] = [
  { title: "Phones and tablets", sub: "Sign in with your own account. These can be added to the Home Screen.", links: [
    { path: "/pit-crew", title: "Pit Crew", what: "Robot problems, the before-match checklist and batteries.", app: "scouting", setup: { href: "/portal/scouting/pit", label: "Set up" } },
    { path: "/scout", title: "Scouting", what: "Scout matches and pits, with or without internet.", app: "scouting", setup: { href: "/portal/scouting/tablets", label: "Pair a tablet" } },
    { path: "/calendar-app", title: "Calendar app", what: "The team calendar on its own, full screen.", app: "calendar" },
    { path: "/here", title: "Check in", what: "Type or scan the code on the kiosk to check in or out.", app: "attendance" },
  ] },
  { title: "Projectors, TVs and kiosks", sub: "Open one on the screen that will show it. If it asks for a code, get one from the button beside it.", links: [
    { path: "/checklist-tv", title: "Checklists on the projector", what: "What's left to pack, what's stuck and what was just checked off.", app: "checklists", setup: { href: "/portal/checklists/admin/tv", label: "Get a code" } },
    { path: "/tv", title: "Tasks on the shop TV", what: "The task boards in large type.", app: "tasks", setup: { href: "/portal/tasks/admin/tv", label: "Get a code" } },
    { path: "/team-tv", title: "Team Dashboard on a TV", what: "The Team Dashboard, sized for a big screen. On a computer, its code is under TV on that page.", app: "dashboard", setup: { href: "/portal/dashboard#team", label: "Team Dashboard" } },
    { path: "/pit", title: "Pit screen", what: "Our next matches, queue times and batteries, for the pit.", app: "scouting", setup: { href: "/portal/scouting/pit", label: "Get a code" } },
    { path: "/kiosk", title: "Attendance kiosk", what: "The check-in screen by the shop door.", app: "attendance", setup: { href: "/portal/attendance/kiosks", label: "Get a code" } },
  ] },
];
