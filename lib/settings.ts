// The Settings app: which app's settings each person can change, and the list behind "Find a setting".
// Safe in the browser. What someone may really change is checked by each app and by the database.
import { PORTAL_APPS } from "@/lib/portal-apps";
import type { IconName } from "@/components/PortalIcon";

export const PERM_APPS = ["calendar", "sponsors", "inventory", "attendance", "events", "scouting", "documentation", "training", "tasks", "checklists", "purchases", "finances", "dashboard"] as const;
export type PermApp = (typeof PERM_APPS)[number];
export const isPermApp = (v: unknown): v is PermApp => (PERM_APPS as readonly unknown[]).includes(v);

/** Sent to the browser with every Settings page. */
export interface Access {
  lead: boolean;
  /** Apps this person can open. */
  open: string[];
  /** settings_scope(): the permissions that matter here, by app. */
  scope: Partial<Record<PermApp, string[]>>;
}

export interface AppInfo { key: string; title: string; icon: IconName; color: string; href: string }
const WEBSITE: AppInfo = { key: "website", title: "Website", icon: "website", color: "bg-[#1f1210] text-white", href: "/portal/admin/site" };
const DASHBOARD: AppInfo = { key: "dashboard", title: "Dashboards", icon: "dashboard", color: "bg-[#6b1e2a] text-white", href: "/portal/dashboard" };
export const appInfo = (key: string): AppInfo => (key === "website" ? WEBSITE : key === "dashboard" ? DASHBOARD : PORTAL_APPS.find((a) => a.key === key) ?? WEBSITE);

export const has = (a: Access, app: PermApp, ...perms: string[]) => perms.some((p) => a.scope[app]?.includes(p));

/** App settings: who sees which app, and where the same settings live in the app itself. */
const SETTINGS: { key: string; href: string; when: (a: Access) => boolean }[] = [
  { key: "calendar", href: "/portal/calendar/settings#look", when: (a) => a.lead || has(a, "calendar", "manage_categories", "manage_groups") },
  { key: "sponsors", href: "/portal/sponsors/admin/settings", when: (a) => has(a, "sponsors", "settings") },
  { key: "inventory", href: "/portal/inventory/admin/settings", when: (a) => has(a, "inventory", "settings", "manage_categories", "manage_locations", "delete_parts") },
  { key: "attendance", href: "/portal/attendance/admin/settings", when: (a) => has(a, "attendance", "settings") },
  { key: "events", href: "/portal/events/admin/settings", when: (a) => has(a, "events", "settings") },
  { key: "scouting", href: "/portal/scouting/crew", when: (a) => has(a, "scouting", "pit_setup", "give_drive_badge") },
  { key: "documentation", href: "/portal/documentation/settings", when: (a) => has(a, "documentation", "folders") },
  { key: "training", href: "/portal/training/admin/settings", when: (a) => has(a, "training", "settings", "manage_areas") },
  { key: "tasks", href: "/portal/tasks/admin/settings", when: (a) => has(a, "tasks", "settings") },
  { key: "checklists", href: "/portal/checklists/admin/settings", when: (a) => has(a, "checklists", "settings") },
  { key: "purchases", href: "/portal/purchases/admin/settings", when: (a) => has(a, "purchases", "settings") },
  { key: "finances", href: "/portal/finances/admin/settings", when: (a) => has(a, "finances", "settings", "manage_budget") },
  { key: "roster", href: "/portal/roster", when: (a) => a.lead },
  { key: "recruiting", href: "/portal/recruiting/settings", when: (a) => a.lead },
  { key: "website", href: "/portal/admin/site", when: (a) => a.lead },
];
export const settingsApps = (a: Access) => SETTINGS.filter((s) => s.when(a));

/** Each app's own permissions page. */
export const PERM_HREF: Record<PermApp, string> = {
  calendar: "/portal/calendar/admin/permissions", sponsors: "/portal/sponsors/admin", inventory: "/portal/inventory/admin/access",
  attendance: "/portal/attendance/admin", events: "/portal/events/admin", scouting: "/portal/scouting/access",
  documentation: "/portal/documentation/access", training: "/portal/training/admin", tasks: "/portal/tasks/admin/access", checklists: "/portal/checklists/admin/access",
  purchases: "/portal/purchases/admin", finances: "/portal/finances/admin", dashboard: "/portal/dashboard",
};
/** Apps where this person can change everyone's permissions. */
export const managedApps = (a: Access) => PERM_APPS.filter((k) => has(a, k, "manage_permissions"));
/** Those, plus the ones where they can only let students in (Finances and Purchases). */
export const permissionApps = (a: Access) => PERM_APPS.filter((k) => has(a, k, "manage_permissions", "grant_access"));

export const permsHref = (app: PermApp, view?: "people" | "students") => `/portal/settings/permissions?app=${app}${view ? `&view=${view}` : ""}`;
/** Permission history: the apps, plus private profile access for Leads. */
export type HistoryApp = PermApp | "profile";
export const historyApps = (a: Access): HistoryApp[] => [...managedApps(a), ...(a.lead ? ["profile" as const] : [])];
export const historyHref = (q: { app?: string; who?: string; before?: number } = {}) =>
  `/portal/settings/permissions?view=history${q.app ? `&app=${q.app}` : ""}${q.who ? `&who=${q.who}` : ""}${q.before ? `&before=${q.before}` : ""}`;
export const appSettingsHref = (app: string, hash = "") => `/portal/settings/apps?app=${app}${hash && `#${hash}`}`;

// ------------------------------------------------------------------ Find a setting
export interface Setting { label: string; app: string; tab: "My Notifications" | "My settings" | "App settings" | "Permissions"; href: string }

/** One line per setting: who can change it, its name, and other words people might type. */
interface Entry { label: string; words?: string; app: string; hash?: string; when?: (a: Access) => boolean }
const open = (k: string) => (a: Access) => a.open.includes(k);

const ALERTS: Entry[] = [
  { label: "Phone alerts and topic", words: "ntfy push notification test topic", app: "settings", hash: "phone" },
  { label: "Separate phone topics for each app", words: "ntfy push own channel split", app: "settings", hash: "phone" },
  { label: "Email address for alerts", words: "mail", app: "profile", hash: "phone" },
  { label: "Event reminders", words: "calendar remind before meeting hour", app: "calendar", hash: "reminders" },
  { label: "Calendar alerts", words: "request approved email push", app: "calendar", hash: "calendar" },
  { label: "Attendance alerts", words: "hours time fix check-out email push", app: "attendance", hash: "attendance", when: open("attendance") },
  { label: "Team Events alerts", words: "shift waitlist sign up email push", app: "events", hash: "events", when: open("events") },
  { label: "Task alerts, and which kinds", words: "assigned comment due late help email push mute", app: "tasks", hash: "tasks", when: open("tasks") },
  { label: "Checklist alerts", words: "pack stuck due item email push", app: "checklists", hash: "checklists", when: open("checklists") },
  { label: "Training alerts", words: "assignment due sign-off email push", app: "training", hash: "training", when: open("training") },
  { label: "Purchase alerts", words: "request approved ordered arrived email push", app: "purchases", hash: "purchases", when: open("purchases") },
  { label: "Low-stock alerts", words: "inventory starred parts email push", app: "inventory", hash: "inventory", when: open("inventory") },
  { label: "Subscription and renewal reminders", words: "finances email push", app: "finances", hash: "finances", when: open("finances") },
  { label: "Documentation alerts", words: "docs check due asked wanted email push", app: "documentation", hash: "documentation", when: open("documentation") },
  { label: "Dashboard alerts", words: "timer countdown widget team announcement email push", app: "dashboard", hash: "dashboard" },
  { label: "Join Us and new account alerts", words: "recruiting signups student mentor sponsor email push", app: "recruiting", hash: "join", when: (a) => a.lead },
  { label: "Team inbox emails", words: "recruiting team address lockouts", app: "recruiting", hash: "inbox", when: (a) => a.lead },
];
const MINE: Entry[] = [
  { label: "Portal theme", words: "dark mode light parchment heritage colors look", app: "settings", hash: "look" },
  { label: "Season decorations", words: "christmas snow holiday theme", app: "settings", hash: "look" },
  { label: "Open my dashboard first", words: "home page start after sign in apps", app: "dashboard", hash: "dashboard" },
  { label: "Dashboard grid size", words: "small medium large phone computer widgets", app: "dashboard", hash: "dashboard" },
  { label: "Dashboard timer sound", words: "ring chime mute", app: "dashboard", hash: "dashboard" },
  { label: "My event style", words: "calendar look tint solid colors", app: "calendar", hash: "calendar" },
  { label: "My calendar link", words: "subscribe ics apple outlook feed", app: "calendar", hash: "calendar" },
  { label: "Google Calendar sync", words: "connect google", app: "calendar", hash: "calendar" },
  { label: "Kiosk PIN", words: "attendance check in code", app: "attendance", hash: "attendance", when: (a) => has(a, "attendance", "use") },
  { label: "Auto check-in and check-out", words: "attendance scan qr code automatic", app: "attendance", hash: "attendance", when: (a) => has(a, "attendance", "use") },
  { label: "Leave me off the leaderboard", words: "attendance hide hours", app: "attendance", hash: "attendance", when: (a) => has(a, "attendance", "hide_board") },
  { label: "How I get paid back", words: "zelle venmo check reimbursement payout", app: "purchases", hash: "purchases", when: open("purchases") },
  { label: "Sign-in email and username", words: "account password login", app: "profile", hash: "profile" },
  { label: "Who can see my details", words: "privacy birthday phone photo", app: "profile", hash: "profile" },
];
const APPS: Entry[] = [
  { label: "Team event style", words: "calendar look default tint solid", app: "calendar", when: (a) => a.lead },
  { label: "Calendar categories", words: "colors public list", app: "calendar", when: (a) => has(a, "calendar", "manage_categories") },
  { label: "Calendar groups", words: "members who sees", app: "calendar", when: (a) => has(a, "calendar", "manage_groups") },
  { label: "Season start and money goal", words: "fundraising month", app: "sponsors" },
  { label: "Show or hide the Admiral sponsor level", words: "tiers levels flagship website", app: "sponsors" },
  { label: "Sponsor statuses", words: "color order", app: "sponsors" },
  { label: "Sponsor checklist templates", words: "steps tasks", app: "sponsors" },
  { label: "Import the website's sponsors", app: "sponsors" },
  { label: "Low-stock buffer, saw kerf and scrap sizes", words: "inventory general minimum", app: "inventory", when: (a) => has(a, "inventory", "settings") },
  { label: "Students' part edits need approval", words: "inventory", app: "inventory", when: (a) => has(a, "inventory", "settings") },
  { label: "Part categories and IPN abbreviations", words: "inventory specs", app: "inventory", when: (a) => has(a, "inventory", "manage_categories") },
  { label: "Inventory locations", words: "bins shelves", app: "inventory", when: (a) => has(a, "inventory", "manage_locations") },
  { label: "Archived parts", words: "deleted restore inventory", app: "inventory", when: (a) => has(a, "inventory", "delete_parts") },
  { label: "Attendance rules", words: "auto check-out hours online kiosk meetings leaderboard", app: "attendance" },
  { label: "Auto check-in and check-out for the team", words: "attendance scan qr code automatic minutes before after", app: "attendance" },
  { label: "Check-in and check-out screen", words: "attendance celebration animation confetti platypus fun medium minimal off", app: "attendance" },
  { label: "Leaderboards and seasons", words: "attendance hours dates start end weekly monthly repeating", app: "attendance" },
  { label: "Google Drive for event photos", words: "connect folder uploads media", app: "events" },
  { label: "Sign-ups, reminders and check-in", words: "events shift waitlist cutoff", app: "events" },
  { label: "Event types", words: "service outreach competition hours", app: "events" },
  { label: "Drive Team badge", words: "competition pit crew members students mentors tag", app: "scouting", hash: "drive-team", when: (a) => has(a, "scouting", "give_drive_badge") },
  { label: "Before-match checklist", words: "competition pit crew robot steps", app: "scouting", hash: "checklist", when: (a) => has(a, "scouting", "pit_setup") },
  { label: "Parts of the robot", words: "competition pit crew problems areas", app: "scouting", hash: "robot-parts", when: (a) => has(a, "scouting", "pit_setup") },
  { label: "Pages and copies in Google Drive", words: "documentation markdown backup photos videos folder", app: "documentation" },
  { label: "How often docs need checking", words: "documentation months check-by", app: "documentation" },
  { label: "Deleted pages and links", words: "documentation restore", app: "documentation" },
  { label: "Training uploads and alert timing", words: "size mb badge due", app: "training", when: (a) => has(a, "training", "settings") },
  { label: "Training areas", words: "who writes mentors subteams", app: "training", when: (a) => has(a, "training", "manage_areas") },
  { label: "Task review, late alerts and delete hold", words: "boards due hour seconds", app: "tasks" },
  { label: "Who can check things off, and reminders", words: "checklists assigned only restrict packing due hours", app: "checklists" },
  { label: "Purchase approval limits", words: "small large two approvers finance sign-off emergency", app: "purchases" },
  { label: "Who can submit purchase requests", words: "students selected", app: "purchases" },
  { label: "Payment methods", words: "purchases card account holder", app: "purchases" },
  { label: "Treasurer", words: "finances", app: "finances", when: (a) => has(a, "finances", "settings") },
  { label: "Bank accounts", words: "finances opening balance reconciled", app: "finances", when: (a) => has(a, "finances", "settings") },
  { label: "Restricted funds", words: "finances grant spend by", app: "finances", when: (a) => has(a, "finances", "settings") },
  { label: "Finance categories", words: "budget spending money in sankey", app: "finances", hash: "categories" },
  { label: "Student and mentor counts on the home page", words: "crew roster stats members", app: "roster" },
  { label: "Join Us forms", words: "recruiting google form native apps script key", app: "recruiting" },
  { label: "Daily server-time budget", words: "cpu vercel low-power website", app: "website", hash: "budget" },
  { label: "Background schedule", words: "cron job run now website", app: "website", hash: "schedule" },
  { label: "Public calendar refresh", words: "cache website", app: "website", hash: "public-refresh" },
  { label: "Calendar view-only", words: "freeze lock website", app: "website", hash: "calendar-view-only" },
  { label: "App icons", words: "website icon favicon logo home screen shortcut install phone browser tab image picture portal attendance kiosk pit crew tasks dashboard tv scouting tablet", app: "website", hash: "website-icon" },
  { label: "Reports from visitors", words: "website feedback bug problem report issue button public signed in", app: "website", hash: "reports" },
  { label: "Loading screen picture", words: "gif animation image mascot video website portal", app: "website", hash: "loading-screen" },
  { label: "Seasonal themes", words: "christmas snow decorations website dates", app: "website", hash: "seasons" },
];

/** Every setting this person can change, for the search box. */
export function settingsFor(a: Access): (Setting & { find: string })[] {
  const apps = new Set(settingsApps(a).map((s) => s.key));
  const line = (e: Entry, tab: Setting["tab"], href: string) => ({ label: e.label, app: e.app, tab, href, find: `${e.label} ${e.words ?? ""} ${appInfo(e.app).title}`.toLowerCase() });
  const ok = (e: Entry) => !e.when || e.when(a);
  return [
    ...ALERTS.filter(ok).map((e) => line(e, "My Notifications", `/portal/settings#${e.hash}`)),
    ...MINE.filter(ok).map((e) => line(e, "My settings", `/portal/settings/mine#${e.hash}`)),
    ...APPS.filter((e) => apps.has(e.app) && ok(e)).map((e) => line(e, "App settings", appSettingsHref(e.app, e.hash))),
    ...managedApps(a).map((k) => line({ label: `${appInfo(k).title} permissions`, words: "roles people access who can", app: k }, "Permissions", permsHref(k))),
    ...permissionApps(a).filter((k) => has(a, k, "grant_access")).map((k) => line({ label: `Student access to ${appInfo(k).title}`, words: "open app allow", app: k }, "Permissions", permsHref(k, "students"))),
    ...(managedApps(a).length ? [line({ label: "Everything one person can do", words: "permissions by person member overrides", app: "settings" }, "Permissions", "/portal/settings/permissions?view=person")] : []),
    ...(historyApps(a).length ? [line({ label: "Permission history", words: "who changed log audit when", app: "settings" }, "Permissions", historyHref())] : []),
    ...(a.lead ? [line({ label: "Private profile access", words: "grant medical contact emergency", app: "profile" }, "Permissions", "/portal/settings/permissions?view=person")] : []),
  ];
}

/** Settings whose name, app or related words hold every word typed. Names that start with it come first. */
export function findSettings<T extends { label: string; find: string }>(all: T[], q: string, max = 8): T[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const first = words.join(" ");
  const rank = (s: T) => { const l = s.label.toLowerCase(); return l.startsWith(first) ? 0 : words.every((w) => l.includes(w)) ? 1 : 2; };
  return all.filter((s) => words.every((w) => s.find.includes(w))).sort((x, y) => rank(x) - rank(y)).slice(0, max);
}
