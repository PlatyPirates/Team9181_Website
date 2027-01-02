// My Dashboard and the Team Dashboard: what a page is made of, the widgets to pick from, and the grid's arithmetic.
// Safe in the browser. The database side is supabase/migrations/0097_dashboard.sql, 0098_dashboard_live.sql and 0119_dashboard_orders.sql; source names here
// match dash_src() and dash_live_src() there.
import { lookOf, type Look } from "./countdown";
import type { IconName } from "@/components/PortalIcon";
import type { ExceptionRow } from "@/lib/calendar/types";

export const DASH_PERMS = ["view_team", "share", "edit_team", "manage_permissions"] as const;

export interface Box { x: number; y: number; w: number; h: number }
/** One widget on a page. `d` is its place on a computer (12 columns), `p` on a phone (2), once someone has moved things there. */
export interface Item { id: string; type: WidgetType; d: Box; p?: Box; cfg: Cfg }
/** `day` is the event day page: which of the items are on it. Only the Team Dashboard has one. No ids: the starting one. */
export interface Layout { items: Item[]; keys: string[]; day?: { on: boolean; ids?: string[]; keys: string[] } }

export type BlockType = "num" | "bar" | "list" | "check" | "count" | "timer" | "btns" | "text" | "chart";
export interface Button { t: string; do: ActionKey; href?: string }
/** Everything a widget or a block can be set to. Each kind uses a few of these. */
export interface Cfg {
  title?: string; label?: string; text?: string;
  at?: string; event?: string; occ?: string; phone?: boolean; email?: boolean;          // countdown (phone also: timer)
  secs?: number; mode?: "down" | "up";                                                  // timer
  buttons?: Button[]; list?: { id: string; t: string }[];
  until?: string; urgent?: boolean;                                                     // announcement
  goal?: number; src?: string; count?: number;
  metric?: string; form?: "bars" | "line"; range?: string; board?: string;              // graph
  name?: string; color?: string; blocks?: Block[]; alert?: NumAlert | null;             // custom widget
  dates?: { id: string; t: string; at: string }[];                                      // season countdown
  look?: Look;                                                                          // countdowns and timers
  polls?: PollLook | null;                                                               // quick polls: one layout for all of them
  early?: number;                                                                       // weather and drive: minutes to be there before
}
export interface Block extends Cfg { id: string; type: BlockType }
export interface NumAlert { src: string; op: "below" | "above"; val: string; screen: boolean; phone: boolean; email: boolean }
export type CustomDef = Pick<Cfg, "name" | "color" | "blocks" | "alert">;

export type Size = "s" | "m" | "l";
export const SIZES: Record<Size, { name: string; row: number; gap: number; px: number; pad: number }> = {
  s: { name: "Small", row: 34, gap: 8, px: 12, pad: 8 },
  m: { name: "Medium", row: 44, gap: 12, px: 14, pad: 12 },
  l: { name: "Large", row: 54, gap: 16, px: 16, pad: 16 },
};
export const COLS = { wide: 12, phone: 2 } as const;
export const MAX_WIDGETS = 30, MAX_BLOCKS = 8, MIN_H = 2, MAX_H = 16;

// ------------------------------------------------------------------ what can be shown
/** Which app someone needs for a source. Same names as the "ok" list from dash_open(). */
export type Ok = "tasks" | "training" | "training_done" | "hours" | "team_hours" | "buys" | "low" | "batteries_ready" | "scouting_data" | "team_page" | "money";
const APP_NAME: Record<Ok, string> = {
  tasks: "Tasks", training: "Training", training_done: "everyone's Training progress", hours: "Attendance", team_hours: "Attendance metrics",
  buys: "Purchases", low: "Inventory", batteries_ready: "Competition", scouting_data: "Competition's scouting data", team_page: "the Team Dashboard", money: "the Finances summary",
};
export const appName = (k: Ok) => APP_NAME[k];

/** `team`: the same number for everyone, so it fits the Team Dashboard and can send the team an alert. */
interface Source { label: string; short: string; need?: Ok; team?: boolean; money?: boolean }
export const NUMS: Record<string, Source> = {
  tasks_due: { label: "My tasks due this week", short: "tasks due this week", need: "tasks" },
  tasks_late: { label: "My late tasks", short: "late tasks", need: "tasks" },
  tasks_open: { label: "My open tasks", short: "open tasks", need: "tasks" },
  training_open: { label: "My training left", short: "modules left", need: "training" },
  hours_week: { label: "My hours this week", short: "hours this week", need: "hours" },
  hours_season: { label: "My hours this season", short: "hours this season", need: "hours" },
  buys_open: { label: "My open purchases", short: "open purchases", need: "buys" },
  team_tasks_late: { label: "Late tasks, whole team", short: "late tasks", need: "tasks", team: true },
  tasks_blocked: { label: "Blocked tasks, whole team", short: "blocked tasks", need: "tasks", team: true },
  help_open: { label: "Tasks that need help", short: "need help", need: "tasks", team: true },
  on_deck: { label: "People checked in now", short: "on deck", team: true },
  batteries_ready: { label: "Batteries ready", short: "batteries ready", need: "batteries_ready", team: true },
  parts_low: { label: "Parts running low", short: "parts running low", need: "low", team: true },
  team_hours_week: { label: "Team hours this week", short: "team hours this week", need: "team_hours", team: true },
  spent_season: { label: "Spent this season", short: "spent this season", need: "money", team: true, money: true },
};
/** `by`: week, day and month run along time; name compares groups side by side. */
interface Metric extends Source { by: "time" | "name"; form: "bars" | "line"; board?: boolean; now?: boolean }
export const CHARTS: Record<string, Metric> = {
  my_hours: { label: "My hours each week", short: "My hours", need: "hours", by: "time", form: "bars" },
  my_tasks_done: { label: "Tasks I finished each week", short: "My finished tasks", need: "tasks", by: "time", form: "bars" },
  my_training: { label: "Training I finished each week", short: "My training", need: "training", by: "time", form: "bars" },
  tasks_left: { label: "Open tasks over time", short: "Open tasks", need: "tasks", team: true, by: "time", form: "line", board: true },
  tasks_done: { label: "Tasks the team finished each week", short: "Finished tasks", need: "tasks", team: true, by: "time", form: "bars" },
  tasks_by_board: { label: "Open tasks by sub-team", short: "Open tasks by sub-team", need: "tasks", team: true, by: "name", form: "bars", now: true },
  tasks_by_status: { label: "Tasks by status", short: "Tasks by status", need: "tasks", team: true, by: "name", form: "bars", board: true, now: true },
  attendance: { label: "People at each meeting", short: "People at meetings", need: "team_hours", team: true, by: "time", form: "line" },
  team_hours: { label: "Team hours each week", short: "Team hours", need: "team_hours", team: true, by: "time", form: "bars" },
  subteam_hours: { label: "Hours by sub-team", short: "Hours by sub-team", need: "team_hours", team: true, by: "name", form: "bars" },
  training_done: { label: "Training the team finished each week", short: "Finished training", need: "training_done", team: true, by: "time", form: "bars" },
  our_scores: { label: "Our score in each match", short: "Our scores", need: "batteries_ready", team: true, by: "name", form: "bars", now: true },
  money: { label: "Money in and spent each month", short: "Money in and spent", need: "money", team: true, money: true, by: "time", form: "bars" },
  money_cats: { label: "Spending by category", short: "Spending by category", need: "money", team: true, money: true, by: "name", form: "bars" },
};
export const RANGES = [["4", "4 weeks"], ["8", "8 weeks"], ["12", "12 weeks"], ["26", "6 months"], ["season", "This season"]] as const;
export interface ChartData { kind: "day" | "week" | "month" | "name" | "match"; x: string[]; s: { n: string; v: number[] }[]; /** The bar to pick out, for kind "name". */ mark?: number }

export const LISTS: Record<string, Source> = {
  tasks: { label: "My tasks", short: "My tasks", need: "tasks" },
  training: { label: "My training", short: "My training", need: "training" },
  buys: { label: "My purchases", short: "My purchases", need: "buys" },
  orders: { label: "Orders to receive", short: "Orders to receive", need: "buys", team: true },
  events: { label: "Next events", short: "Next events", team: true },
  help: { label: "Needs help", short: "Needs help", need: "tasks", team: true },
  deck: { label: "On deck now", short: "On deck now", team: true },
  low: { label: "Parts running low", short: "Parts running low", need: "low", team: true },
};
export const EVENTS = "events|45";
const listKey = (src?: string) => (src === "events" ? EVENTS : src ?? "tasks");

/** What a button can do. Nothing else: one person's widget must not be able to act as someone else. */
export const ACTIONS = {
  link: "Open a page or link", checkin: "Check in or out", task: "Add a task", help: "Ask for help on a task", parts: "Ask for parts", timer: "Start the timer here",
} as const;
export type ActionKey = keyof typeof ACTIONS;
/** Only portal and site pages, and https links. Anything else (javascript:, data:) never becomes a link. */
export function safeHref(v: string | undefined): string | null {
  const s = (v ?? "").trim();
  if (/^\/(?![/\\])[^\s\\]*$/.test(s)) return s;
  if (/^https:\/\/[^\s/]+\.[^\s]+$/i.test(s)) return s;
  return null;
}

// ------------------------------------------------------------------ the widgets
export type WidgetType = "cd" | "timer" | "btns" | "note" | "chart" | "wait" | "tasks" | "training" | "meet" | "hours" | "buys" | "orders" | "events" | "news" | "boards" | "help" | "deck" | "todo" | "low"
  | "match" | "sofar" | "scouted" | "batteries" | "compare" | "poll" | "shouts" | "season" | "trip" | "custom";
export interface WidgetInfo {
  name: string; about: string; icon: IconName | "clock" | "bell" | "note" | "link" | "star" | "mega" | "chart" | "flag" | "battery" | "poll" | "heart" | "sun" | "trophy"; color: string;
  /** Width and height on a computer, on a phone, and on a phone at the small size. */
  d: [number, number]; p: [number, number]; ps: [number, number];
  need?: Ok; key?: string; group?: "Basics" | "My work" | "Team" | "Competition"; form?: BlockType | "note" | "news" | "hours" | "match" | "season" | "trip"; cfg?: Cfg;
  /** Only makes sense on one of the two pages. */
  only?: "mine" | "team";
}
const day = 86400000;
export const WIDGETS: Record<WidgetType, WidgetInfo> = {
  cd: { name: "Countdown", about: "Time left until a date or a calendar event", icon: "clock", color: "#6b1e2a", d: [4, 3], p: [1, 3], ps: [1, 3], group: "Basics", form: "count" },
  timer: { name: "Timer", about: "Count down, or up as a stopwatch", icon: "clock", color: "#7c3aed", d: [4, 4], p: [2, 4], ps: [1, 4], group: "Basics", form: "timer", cfg: { secs: 600, mode: "down" } },
  btns: { name: "Quick buttons", about: "Open a page or do one thing, in one press", icon: "link", color: "#475569", d: [4, 3], p: [2, 3], ps: [2, 3], group: "Basics", form: "btns",
    cfg: { buttons: [{ t: "Ask for help", do: "help" }, { t: "New task", do: "task" }, { t: "Ask for parts", do: "parts" }, { t: "Calendar", do: "link", href: "/portal/calendar" }] } },
  note: { name: "Note", about: "Anything you want to remember", icon: "note", color: "#8a6414", d: [4, 3], p: [2, 3], ps: [1, 4], group: "Basics", form: "note" },
  chart: { name: "Graph", about: "Hours, tasks, attendance, training or money over time", icon: "chart", color: "#1e40af", d: [6, 6], p: [2, 5], ps: [2, 5], group: "Basics", form: "chart" },
  wait: { name: "Waiting on you", about: "Everything in your apps that needs you", icon: "bell", color: "#b91c1c", d: [4, 6], p: [2, 5], ps: [2, 4], key: "wait", group: "My work", only: "mine" },
  tasks: { name: "My tasks", about: "Tick them off right here", icon: "tasks", color: "#0e7490", d: [4, 6], p: [2, 5], ps: [1, 5], need: "tasks", key: "tasks", group: "My work", only: "mine" },
  training: { name: "My training", about: "What's assigned and when it's due", icon: "training", color: "#b45309", d: [4, 4], p: [2, 4], ps: [1, 4], need: "training", key: "training", group: "My work", only: "mine" },
  meet: { name: "Next meeting", about: "Check in, or say you can't make it", icon: "attendance", color: "#4338ca", d: [4, 3], p: [2, 3], ps: [1, 4], key: "meet", group: "My work" },
  hours: { name: "My hours", about: "This week and this season, against a goal if you set one", icon: "attendance", color: "#4338ca", d: [4, 3], p: [1, 3], ps: [1, 3], need: "hours", key: "hours", group: "My work", form: "hours", only: "mine" },
  buys: { name: "My purchases", about: "Where each request is", icon: "purchase", color: "#7c3aed", d: [4, 4], p: [2, 4], ps: [1, 4], need: "buys", key: "buys", group: "My work", only: "mine" },
  orders: { name: "Orders to receive", about: "Purchases with items that haven't arrived, or only partly", icon: "purchase", color: "#7c3aed", d: [4, 5], p: [2, 4], ps: [2, 4], need: "buys", key: "orders", group: "Team" },
  events: { name: "Coming up", about: "The next events on the calendar", icon: "calendar", color: "#6b1e2a", d: [4, 5], p: [2, 4], ps: [1, 5], key: EVENTS, group: "Team" },
  news: { name: "Announcement", about: "A message to the whole team", icon: "mega", color: "#6b1e2a", d: [8, 3], p: [2, 3], ps: [2, 3], group: "Team", form: "news", only: "team" },
  boards: { name: "Sub-team progress", about: "How far each Tasks board is", icon: "tasks", color: "#0e7490", d: [4, 6], p: [2, 6], ps: [1, 6], need: "tasks", key: "boards", group: "Team" },
  help: { name: "Needs help", about: "Tasks where someone asked for a hand", icon: "bell", color: "#b91c1c", d: [4, 4], p: [2, 4], ps: [1, 4], need: "tasks", key: "help", group: "Team" },
  deck: { name: "On deck now", about: "Who's checked in at the shop", icon: "roster", color: "#475569", d: [4, 4], p: [2, 4], ps: [1, 4], key: "deck", group: "Team" },
  todo: { name: "Checklist", about: "A list to tick. On the team page everyone shares the ticks", icon: "tasks", color: "#15803d", d: [4, 5], p: [2, 4], ps: [1, 5], group: "Team", form: "check" },
  low: { name: "Parts running low", about: "From Inventory", icon: "inventory", color: "#0f766e", d: [4, 4], p: [2, 4], ps: [1, 4], need: "low", key: "low", group: "Team" },
  match: { name: "Next match", about: "Countdown to the queue, our color, partners and opponents", icon: "flag", color: "#b91c1c", d: [6, 6], p: [2, 7], ps: [2, 7], key: "match", group: "Competition", form: "match" },
  sofar: { name: "Our event so far", about: "Rank, record and our last scores", icon: "trophy", color: "#8a6414", d: [4, 5], p: [2, 5], ps: [1, 6], need: "batteries_ready", key: "sofar", group: "Competition" },
  compare: { name: "Compare teams", about: "Us next to every other team, on any number our scouts keep", icon: "chart", color: "#1e40af", d: [6, 7], p: [2, 7], ps: [2, 7], need: "scouting_data", key: "scouting_data", group: "Competition" },
  scouted: { name: "Scouting progress", about: "Robots missed, pits left, and who's on shift", icon: "roster", color: "#0f766e", d: [4, 6], p: [2, 6], ps: [1, 7], need: "batteries_ready", key: "scouted", group: "Competition" },
  batteries: { name: "Batteries", about: "What's in the robot, resting or bad, and which to use next", icon: "battery", color: "#15803d", d: [4, 5], p: [2, 5], ps: [1, 6], need: "batteries_ready", key: "batteries", group: "Competition" },
  poll: { name: "Quick poll", about: "Ask the team something and watch the answers come in", icon: "poll", color: "#7c3aed", d: [4, 5], p: [2, 5], ps: [2, 5], need: "team_page", key: "polls", group: "Team" },
  shouts: { name: "Shout-outs", about: "Thank someone where everyone sees it", icon: "heart", color: "#be185d", d: [4, 5], p: [2, 5], ps: [2, 5], need: "team_page", key: "shouts", group: "Team" },
  season: { name: "Season countdown", about: "Kickoff and every calendar event with a countdown", icon: "clock", color: "#6b1e2a", d: [4, 4], p: [2, 4], ps: [2, 4], key: "flagged", group: "Team", form: "season", cfg: { dates: [{ id: "kickoff", t: "2027 Kickoff", at: "2027-01-09T17:00:00.000Z" }] } },
  trip: { name: "Weather and drive", about: "The forecast at the next event, and when to leave the shop", icon: "sun", color: "#b45309", d: [4, 6], p: [2, 5], ps: [2, 5], group: "Team", form: "trip" },
  custom: { name: "Your own widget", about: "Built from blocks", icon: "star", color: "#6b1e2a", d: [4, 5], p: [2, 5], ps: [1, 5] },
};
export const COLORS = [["Maroon", "#6b1e2a"], ["Gold", "#8a6414"], ["Teal", "#0f766e"], ["Blue", "#1e40af"], ["Purple", "#7c3aed"], ["Slate", "#475569"]] as const;
export const BLOCKS: Record<BlockType, { name: string; about: string; rows: number; start: Cfg }> = {
  num: { name: "Number", about: "One count, big", rows: 1, start: { src: "tasks_due" } },
  bar: { name: "Progress bar", about: "A count against a goal", rows: 1, start: { src: "hours_season", goal: 60 } },
  chart: { name: "Graph", about: "Something over time", rows: 3, start: { metric: "my_hours", range: "8" } },
  list: { name: "List", about: "Tasks, events, low parts", rows: 3, start: { src: "tasks", count: 3 } },
  check: { name: "Checklist", about: "Your own items", rows: 2, start: { list: [] } },
  count: { name: "Countdown", about: "To a date or event", rows: 2, start: {} },
  timer: { name: "Timer", about: "Down, or a stopwatch", rows: 2, start: { secs: 600, mode: "down" } },
  btns: { name: "Buttons", about: "One press each", rows: 1, start: { buttons: [{ t: "Open Tasks", do: "link", href: "/portal/tasks" }] } },
  text: { name: "Text", about: "Anything", rows: 1, start: { text: "" } },
};

export const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => (b % 36).toString(36)).join("") + Date.now().toString(36);
export const chartKey = (c: Cfg) => `chart|${c.metric ?? "my_hours"}|${c.range ?? "8"}${c.board ? `|${c.board}` : ""}`;
export const tripKey = (c: Cfg) => `trip|${c.event ? `${c.event}|${c.occ ?? ""}` : "next"}`;
export const countKey = (c: Cfg) => (c.event ? `count|${c.event}|${c.occ ?? ""}` : null);

function blockKeys(b: Block): (string | null)[] {
  switch (b.type) {
    case "num": case "bar": return [`num|${b.src}`];
    case "chart": return [chartKey(b)];
    case "list": return [listKey(b.src)];
    case "count": return [countKey(b)];
    case "btns": return b.buttons?.some((x) => x.do === "checkin") ? ["meet"] : [];
    default: return [];
  }
}
/** The data one widget reads, as dash_src() names. */
export function keysOf(i: Pick<Item, "type" | "cfg">): string[] {
  const own = i.type === "chart" ? [chartKey(i.cfg)] : i.type === "cd" ? [countKey(i.cfg)] : i.type === "trip" ? [tripKey(i.cfg)]
    : i.type === "btns" ? blockKeys({ ...i.cfg, id: "", type: "btns" })
      : i.type === "custom" ? [...(i.cfg.blocks ?? []).flatMap(blockKeys), i.cfg.alert ? `num|${i.cfg.alert.src}` : null]
        : [WIDGETS[i.type]?.key ?? null];
  return own.filter((k): k is string => !!k);
}
export const dataKeys = (items: Item[]) => Array.from(new Set(items.flatMap(keysOf)));
export const layoutOf = (items: Item[]): Layout => ({ items, keys: dataKeys(items) });
/** The Team Dashboard: every day's page and the event day page. `day` null: not changed from the starting one. */
export interface TeamPages { main: Item[]; day: Item[] | null; on: boolean }
export function teamLayout(p: TeamPages): Layout {
  return { items: [...p.main, ...(p.day ?? [])], keys: dataKeys(p.main), day: { on: p.on, ...(p.day ? { ids: p.day.map((i) => i.id) } : {}), keys: dataKeys(p.day ?? []) } };
}
/** Null main: the page was never published. */
export function teamPages(l: Layout | null | undefined): { main: Item[] | null; day: Item[] | null; on: boolean } {
  if (!l) return { main: null, day: null, on: true };
  const ids = l.day?.ids && new Set(l.day.ids);
  return { main: ids ? l.items.filter((i) => !ids.has(i.id)) : l.items, day: ids ? l.items.filter((i) => ids.has(i.id)) : null, on: l.day?.on ?? true };
}

/** The app a source comes from, or null when everyone has it. */
function needOf(key: string): Ok | null {
  const [a = "", b = ""] = key.split("|");
  if (a === "num") return NUMS[b]?.need ?? null;
  if (a === "chart") return CHARTS[b]?.need ?? null;
  if (a === "trip") return null;
  return Object.values(WIDGETS).find((w) => w.key === key)?.need ?? null;
}
/** The apps a widget needs. It's left out for someone who has none of them. */
export const needsOf = (i: Pick<Item, "type" | "cfg">): Ok[] => Array.from(new Set(keysOf(i).map(needOf).filter((k): k is Ok => !!k)));
/** Can this person see anything in this widget? A custom widget stays while any part of it works for them. */
export function showsFor(i: Item, ok: Set<string>): boolean {
  if (i.type !== "custom") return needsOf(i).every((n) => ok.has(n));
  const b = i.cfg.blocks ?? [];
  return !b.length || b.some((x) => blockKeys(x).every((k) => { const n = k && needOf(k); return !n || ok.has(n); }));
}
export const blockOk = (b: Block, ok: Set<string>) => blockKeys(b).every((k) => { const n = k && needOf(k); return !n || ok.has(n); });

/** Widgets whose settings include how the time looks, and what each starts from. */
export const LOOKS: Partial<Record<WidgetType | BlockType, Look>> = {
  cd: { name: "none" }, timer: { name: "none", style: "clock" }, season: { name: "top" }, count: { name: "top", fill: false, ts: 2, ns: 1, pos: 3 },
};
/** Without the title bar, the name moves in next to the time. */
export const lookFor = (type: WidgetType | BlockType, cfg: Cfg, block = false) => {
  const d = block && type === "timer" ? { name: "top", style: "clock", fill: false, ts: 2.4, ns: 1, pos: 3 } as const : LOOKS[type] ?? {};
  return lookOf(cfg.look, cfg.look?.bare && d.name === "none" ? { ...d, name: "top" } : d);
};

export const titleOf = (i: Pick<Item, "type" | "cfg">) =>
  (i.type === "custom" ? i.cfg.name : i.cfg.title)?.trim() || (i.type === "chart" ? CHARTS[i.cfg.metric ?? "my_hours"]?.short : null) || WIDGETS[i.type]?.name || "Widget";

// ------------------------------------------------------------------ the grid
type Placed = { id: string } & Box;
const hit = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const byPlace = (a: Box, b: Box) => a.y - b.y || a.x - b.x;

/** Drops everything as high as it goes. The one being moved (`first`) keeps its place and the others make room. */
export function settle(items: Placed[], first: string | null = null): Placed[] {
  const order = [...items].sort((a, b) => (a.id === first ? -1 : b.id === first ? 1 : byPlace(a, b)));
  const put: Placed[] = [];
  for (const o of order) {
    const n = { ...o };
    while (put.some((p) => hit(n, p))) n.y++;
    if (n.id !== first) while (n.y > 0 && !put.some((p) => hit({ ...n, y: n.y - 1 }, p))) n.y--;
    put.push(n);
  }
  const at = new Map(put.map((p) => [p.id, p]));
  return items.map((i) => at.get(i.id)!);
}

/** A phone order made from the computer one: the same reading order, two to a row where they're narrow enough. */
export function phoneFrom(items: Item[], size: Size): Placed[] {
  const put: Placed[] = [];
  for (const i of [...items].sort((a, b) => byPlace(a.d, b.d))) {
    const t = WIDGETS[i.type] ?? WIDGETS.custom;
    const [w, h] = size === "s" ? t.ps : t.p;
    // A graph inside a custom widget needs the whole width to be readable.
    const wide = i.type === "custom" && i.cfg.blocks?.some((b) => b.type === "chart" || (b.type === "btns" && (b.buttons?.length ?? 0) > 2));
    const n: Placed = { id: i.id, x: 0, y: 0, w: wide ? 2 : w, h: i.type === "custom" ? customRows(i.cfg.blocks ?? []) : h };
    for (;;) {
      if (!put.some((p) => hit(n, p))) break;
      if (n.w === 1 && n.x === 0) n.x = 1; else { n.x = 0; n.y++; }
    }
    put.push(n);
  }
  // A narrow one with nothing beside it takes the whole row.
  return put.map((n) => (n.w === 1 && !put.some((p) => p !== n && p.y < n.y + n.h && n.y < p.y + p.h) ? { ...n, x: 0, w: 2 } : n));
}
export const customRows = (b: Block[]) => Math.min(MAX_H, Math.max(3, 1 + b.reduce((n, x) => n + BLOCKS[x.type].rows, 0)));

/** Where everything sits on this screen. */
export function places(items: Item[], phone: boolean, size: Size): Placed[] {
  if (!phone) return settle(items.map((i) => ({ id: i.id, ...i.d })));
  if (!items.some((i) => i.p)) return phoneFrom(items, size);
  const auto = new Map(phoneFrom(items, size).map((p) => [p.id, p]));
  return settle(items.map((i) => (i.p ? { id: i.id, ...i.p } : { ...auto.get(i.id)!, y: 999 })));
}
/** The items with these places saved, for this kind of screen only. */
export function withPlaces(items: Item[], at: Placed[], phone: boolean): Item[] {
  const m = new Map(at.map((p) => [p.id, p]));
  return items.map((i) => { const q = m.get(i.id); if (!q) return i; const b = { x: q.x, y: q.y, w: q.w, h: q.h }; return phone ? { ...i, p: b } : { ...i, d: b }; });
}
/** Ready-made structures, like the Layout button in Documentation. Widths in columns. */
export const STRUCTURES: { name: string; cols: number[] }[] = [
  { name: "2 columns", cols: [6, 6] }, { name: "Narrow and wide", cols: [4, 8] }, { name: "Wide and narrow", cols: [8, 4] },
  { name: "3 columns", cols: [4, 4, 4] }, { name: "Wide middle", cols: [3, 6, 3] }, { name: "4 columns", cols: [3, 3, 3, 3] },
];
export const PHONE_STRUCTURES: typeof STRUCTURES = [{ name: "1 column", cols: [2] }, { name: "2 columns", cols: [1, 1] }];
/** Sorts everything into columns: each widget goes to the shortest column, in reading order. */
export function arrange(at: Placed[], cols: number[]): Placed[] {
  const h = cols.map(() => 0), xs = cols.map((_, i) => cols.slice(0, i).reduce((a, b) => a + b, 0));
  return [...at].sort(byPlace).map((i) => {
    const c = h.indexOf(Math.min(...h));
    const n = { ...i, x: xs[c]!, w: cols[c]!, y: h[c]! };
    h[c]! += i.h;
    return n;
  });
}
/** Puts a new widget in the first gap it fits in, so nothing else has to move. An announcement goes on top. */
export function addItem(items: Item[], type: WidgetType, cfg: Cfg, size: Size): Item[] {
  const t = WIDGETS[type], id = uid(), h = type === "custom" ? customRows(cfg.blocks ?? []) : 0;
  const put = (at: Placed[], w: number, rows: number, cols: number): Placed[] => {
    const n: Placed = { id, x: 0, y: 0, w, h: rows };
    if (type === "news") return settle(settle([...at, n], id));
    while (at.some((p) => hit(n, p))) { if (n.x + w < cols) n.x++; else { n.x = 0; n.y++; } }
    return settle([...at, n]);
  };
  const next: Item[] = [...items, { id, type, cfg, d: { x: 0, y: 0, w: t.d[0], h: h || t.d[1] } }];
  const wide = withPlaces(next, put(items.map((i) => ({ id: i.id, ...i.d })), t.d[0], h || t.d[1], COLS.wide), false);
  if (!items.some((i) => i.p)) return wide;
  const [w, ph] = size === "s" ? t.ps : t.p;
  return withPlaces(wide, put(places(items, true, size), w, h || ph, COLS.phone), true);
}

// ------------------------------------------------------------------ the page someone starts with
type Start = [WidgetType, number, number, Cfg?, number?, number?];
const build = (name: string, list: Start[]): Item[] =>
  list.map(([type, x, y, cfg, w, h], n) => { const t = WIDGETS[type]; return { id: `${name}${n}`, type, d: { x, y, w: w ?? t.d[0], h: h ?? t.d[1] }, cfg: { ...t.cfg, ...cfg } }; });

/** Filled in by role, without the apps they can't open. */
export function starter(team: boolean, role: string, ok: Set<string>): Item[] {
  let list: Start[];
  if (team) {
    list = [["events", 0, 0], ["boards", 4, 0], ["help", 8, 0], ["deck", 0, 5], ["low", 8, 4], ["season", 4, 6], ["poll", 0, 9], ["shouts", 4, 10], ["trip", 8, 8], ["chart", 0, 14, { metric: "tasks_done", range: "8" }]];
  } else if (role === "parent") {
    list = [["wait", 0, 0], ["events", 4, 0], ["deck", 8, 0], ["note", 8, 4], ["season", 4, 5], ["trip", 8, 7]];
  } else if (role.startsWith("student") || role === "team_captain") {
    list = [["wait", 0, 0], ["meet", 4, 0], ["hours", 8, 0], ["tasks", 4, 3], ["timer", 8, 3], ["training", 0, 6], ["events", 8, 7], ["btns", 4, 9], ["chart", 0, 12, { metric: "my_hours", range: "8" }], ["chart", 6, 12, { metric: "my_tasks_done", range: "8" }], ["season", 0, 18]];
    if (role !== "student") list.push(["help", 4, 18]);
  } else {
    list = [["wait", 0, 0], ["events", 4, 0], ["help", 8, 0], ["boards", 4, 5], ["deck", 8, 4], ["tasks", 0, 6], ["chart", 0, 12, { metric: "tasks_left", range: "8" }], ["chart", 6, 12, { metric: ok.has("team_hours") ? "attendance" : "my_hours", range: "8" }], ["low", 8, 8], ["season", 4, 10]];
  }
  return fit(build(team ? "team" : "mine", list), ok);
}
function fit(all: Item[], ok: Set<string>): Item[] {
  const items = all.filter((i) => showsFor(i, ok));
  return withPlaces(items, settle(items.map((i) => ({ id: i.id, ...i.d }))), false);
}

/** The event day page until someone changes it. */
export const dayStarter = (ok: Set<string>) => fit(build("day", [["match", 0, 0], ["sofar", 6, 0, undefined, 3], ["batteries", 9, 0, undefined, 3], ["scouted", 0, 6, undefined, 6], ["compare", 6, 6], ["chart", 0, 12, { metric: "our_scores" }], ["trip", 6, 13, undefined, 6], ["poll", 0, 18, undefined, 6], ["events", 6, 19, undefined, 6]]), ok);

// ------------------------------------------------------------------ data shapes from dash_src()
export interface Row { t: string; d?: string | null; href?: string }
export interface WaitRow { app: string; t: string; d: string; href: string; go: string; l: 0 | 1 | 2 }
export interface EventsData { rows: { id: string; title: string; starts_at: string; ends_at: string; all_day: boolean; rrule: string | null; location: string | null; description: null; notes: null }[]; ex: ExceptionRow[] }
export interface MeetData extends EventsData {
  win: { open: boolean; event_id: string; title: string; starts_at: string; ends_at: string; opens_at: string; closes_at: string } | null;
  use: boolean; kiosk: boolean; open: { at: string; kind: string } | null;
  away: { id: string; event: string | null; occ: string | null; from: string | null; to: string | null; kind: string }[];
}
export interface EventDay { id: string; name: string; starts: string | null; ends: string | null; code: string | null; today: boolean }
export interface SoFar { name?: string; us?: { rank?: number; rp?: number; record?: [number, number, number] } | null; at?: string | null; n?: number; m?: [match: string, us: number, them: number][] }
export interface Scouted { name?: string; seen: number; of: number; missed: [match: string, robots: number][]; teams: number; pits: number[]; on: { k: string; who: [station: string, name: string | null][] }[] }
/** Sent to the window after a vote, so the bar and the widget keep up with each other. */
export const POLLS_CHANGED = "dash-polls";
export interface PollData {
  id: string; q: string; o: string[]; multi: boolean; named: boolean; at: string; closes: string | null; over: boolean; by: string | null; run: boolean; people: number;
  /** May delete it: Leads only. */ del?: boolean;
  /** Who it's for, like "Mechanical, Drive Team". Null for the whole team. */ for?: string | null;
  /** False when they may look but aren't in the group: the person who started it, and Leads. */ asked?: boolean;
  /** Positions from 1. */ mine: number[] | null;
  /** Null until this person has voted. */ n: number[] | null; who: string[][] | null;
  // Edits (0129). Missing until that migration has run.
  /** How many times it was changed. A vote sends it along, so it can't land on an older list of answers. */ rev?: number;
  /** The number that stays with each answer, in the order of `o`. */ ids?: number[];
  /** When it was last changed. */ edited?: string | null;
  /** May change it: editors while it's open, Leads always. */ edit?: boolean;
  /** Answers this person picked that were taken off since. */ lost?: string[] | null;
  // Pictures, dates and layouts (0130).
  /** The picture and date of each answer, in the order of `o`. */ x?: PollExtra[];
  /** Null = tiles when an answer has a picture or a date, otherwise a list. */ look?: PollLook | null;
}
/** d = a day, maybe with a time, as the clock on the wall says it: "2027-01-09" or "2027-01-09T14:00". img = where the picture is kept. */
export interface PollExtra { img?: string; d?: string }
export type PollLook = "list" | "tiles" | "big" | "chips";
export const POLL_LOOKS: { key: PollLook; name: string }[] = [{ key: "list", name: "List" }, { key: "tiles", name: "Tiles in a grid" }, { key: "big", name: "Big pictures" }, { key: "chips", name: "Small buttons" }];
export const pollLook = (p: Pick<PollData, "look" | "x">): PollLook => p.look ?? (p.x?.some((x) => x.img || x.d) ? "tiles" : "list");
/** The parts of an answer's date. Read as written, whatever time zone this device is in. */
export function dayParts(d: string) {
  const t = new Date(`${d.length > 10 ? d : `${d}T00:00`}Z`), f = (o: Intl.DateTimeFormatOptions) => t.toLocaleString("en-US", { timeZone: "UTC", ...o });
  return { week: f({ weekday: "short" }), month: f({ month: "short" }), day: f({ day: "numeric" }), time: d.length > 10 ? f({ hour: "numeric", minute: "2-digit" }).replace("\u202f", " ") : "" };
}
/** "Sat, Jan 9, 2:00 PM": what an answer says when it's only a date. The database (dash_poll_word) writes it the same way. */
export const dayWords = (d: string) => { const p = dayParts(d); return `${p.week}, ${p.month} ${p.day}${p.time ? `, ${p.time}` : ""}`; };
/** A poll as it was at one moment. n = votes, only for Leads. */
export interface PollShot { q: string; o: { id: number; t: string; n?: number; img?: string; d?: string }[] }
/** What's different between two versions. Answers are matched by their number, so a reworded one isn't "removed and added". */
export function pollChanges(before: PollShot, after: PollShot) {
  const was = new Map(before.o.map((x) => [x.id, x])), is = new Map(after.o.map((x) => [x.id, x]));
  const stayed = (l: PollShot["o"], other: Map<number, unknown>) => l.filter((x) => other.has(x.id)).map((x) => x.id).join();
  return {
    q: before.q !== after.q ? [before.q, after.q] : null,
    words: after.o.flatMap((x) => { const w = was.get(x.id); return w && w.t !== x.t ? [[w.t, x.t]] : []; }),
    // A date that is the answer's words already shows up above.
    dates: after.o.flatMap((x) => { const w = was.get(x.id); return w && (w.d ?? "") !== (x.d ?? "") && (w.t === x.t || (!!x.d && x.t !== dayWords(x.d))) ? [{ t: x.t, was: w.d, is: x.d }] : []; }),
    pics: after.o.flatMap((x) => { const w = was.get(x.id); return w && (w.img ?? "") !== (x.img ?? "") ? [{ t: x.t, was: w.img, is: x.img }] : []; }),
    added: after.o.filter((x) => !was.has(x.id)),
    gone: before.o.filter((x) => !is.has(x.id)),
    order: stayed(before.o, is) !== stayed(after.o, was) ? after.o.map((x) => x.t) : null,
  };
}
export interface ShoutData { id: string; by: string | null; to: string[] | null; text: string; at: string; del: boolean }
export interface FlaggedData extends EventsData { rows: (EventsData["rows"][number] & { private?: boolean })[] }
export interface Forecast { days: { d: string; code: number; hi: number; lo: number; rain: number | null; wind: number | null }[] }
export interface TripData {
  gone?: boolean; private?: boolean; none?: boolean; title?: string; place?: string | null; at?: string; end?: string; all_day?: boolean; href?: string; shop: boolean; from?: string | null; q?: string;
  found?: boolean; tried?: boolean; city?: string | null; weather?: Forecast | null; drive?: { secs: number; meters: number } | null; stale?: boolean;
}
export interface TimerValue { end?: string | null; left?: number | null; from?: string | null; base?: number }
export interface Prefs { size_phone: Size; size_wide: Size; open_first: "apps" | "dash"; sound: boolean }
export const PREFS: Prefs = { size_phone: "s", size_wide: "m", open_first: "apps", sound: true };
export interface Loaded {
  now: string; role: string; can: { view: boolean; edit: boolean; share: boolean }; ok: string[] | null; prefs: Prefs | null; phone: boolean;
  page: { id: string; layout: Layout | null; version: number; at: string; by: string | null; lock: { me: boolean; name: string } | null } | null;
  state: { w: string; k: string; v: unknown }[]; data: Record<string, unknown>; event: EventDay | null;
}
/** From dash_tv(): the Team Dashboard as a TV may show it. */
export interface TvLoaded { ok: boolean; now: string; name: string | null; layout: Layout | null; version: number; event: EventDay | null; state: Loaded["state"]; data: Record<string, unknown> }

// ------------------------------------------------------------------ words
const TZ = "America/Chicago";
export const clockTime = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).replace(":00", "");
const ymd = (t: number) => new Date(t).toLocaleDateString("en-CA", { timeZone: TZ });
/** "Today, 6 PM", "Tue, 6 PM", "Mar 6". */
export function whenText(iso: string, allDay: boolean, now = Date.now()): string {
  const t = Date.parse(iso), d = ymd(t);
  const date = d === ymd(now) ? "Today" : d === ymd(now + day) ? "Tomorrow"
    : new Date(t).toLocaleDateString("en-US", t - now < 6 * day && t > now ? { timeZone: TZ, weekday: "short" } : { timeZone: TZ, month: "short", day: "numeric" });
  return allDay ? date : `${date}, ${clockTime(iso)}`;
}
export const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
export const amount = (n: number, isMoney?: boolean) => (isMoney ? money(n) : n.toLocaleString("en-US", { maximumFractionDigits: 1 }));
/** 1:05:09, 24:59 */
export function hms(secs: number): string {
  const s = Math.max(0, Math.round(secs)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`;
}
