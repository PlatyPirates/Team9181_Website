// Tasks app: types and small helpers shared by its pages. Rules here mirror the tsk_* SQL
// functions (0066_tasks.sql up to 0073_tasks_more.sql) so buttons match what's allowed; the database has the last word.
export const TSK_PERMS = ["view", "propose", "self_assign", "manage_subteam", "manage_all", "delete_tasks", "boards", "statuses", "settings", "manage_permissions"] as const;
export type TskPerm = (typeof TSK_PERMS)[number];

export type Kind = "idea" | "ready" | "active" | "blocked" | "review" | "done";
/** How a status behaves, in the words Leads see when they add one. */
export const KINDS: { key: Kind; label: string; hint: string }[] = [
  { key: "idea", label: "Suggested", hint: "Waiting for someone who runs the board to accept it. Students' suggestions land here." },
  { key: "ready", label: "Ready to start", hint: "Accepted. Anyone can pick it up." },
  { key: "active", label: "Being worked on", hint: "Someone is on it." },
  { key: "blocked", label: "Blocked", hint: "Has to name what it's waiting on, and unblocks itself when that's sorted." },
  { key: "review", label: "Waiting for a check", hint: "Finished by the student; someone who runs the board checks it." },
  { key: "done", label: "Finished", hint: "Closed. It leaves My tasks and stops reminders." },
];

export type Priority = "low" | "normal" | "high" | "urgent";
export const PRIORITIES: { key: Priority; label: string; cls: string }[] = [
  { key: "urgent", label: "Urgent", cls: "bg-[#b91c1c] text-white" },
  { key: "high", label: "High", cls: "bg-[#fee2e2] text-[#b91c1c]" },
  { key: "normal", label: "Normal", cls: "" },
  { key: "low", label: "Low", cls: "bg-[#e0f2fe] text-[#075985]" },
];
export const SIZES = ["S", "M", "L", "XL"] as const;
/** A rough guess at how much work a task is, so nobody has to estimate hours. */
export const SIZE_HINTS: Record<(typeof SIZES)[number], string> = { S: "Small: part of a meeting", M: "Medium: about one meeting", L: "Large: a few meetings", XL: "Huge: a week or more. Try splitting it" };
export const COLORS = ["#b91c1c", "#b45309", "#15803d", "#0f766e", "#0891b2", "#1d4ed8", "#7c3aed", "#be185d", "#9a3412", "#475569"];

export interface Status { id: string; name: string; color: string; kind: Kind }
/** A section of a board. Its progress and status come from its tasks (groupState). */
export interface GroupInfo { id: string; name: string; color: string; /** People picked to run this group. Missing in a copy saved before 0070. */ leads?: string[]; /** Projects it's linked to. */ projects?: string[] }
export type ColKind = "text" | "number" | "date" | "check" | "choice" | "links";
export const COL_KINDS: { key: ColKind; label: string; hint: string }[] = [
  { key: "text", label: "Text", hint: "Notes, a machine, a location" },
  { key: "number", label: "Number", hint: "How many, a cost" },
  { key: "date", label: "Date", hint: "Ordered on, needed by" },
  { key: "check", label: "Checkbox", hint: "Yes or no" },
  { key: "choice", label: "Choice", hint: "Pick one from your own list" },
  { key: "links", label: "Links", hint: "Web pages, with your own text" },
];
/** A column a board added for itself. */
export interface ColumnDef { id: string; name: string; kind: ColKind; options: string[] }
/** Every board has these two. */
export const NOTES: ColumnDef = { id: "notes", name: "Notes", kind: "text", options: [] };
export const LINKS: ColumnDef = { id: "links", name: "Links", kind: "links", options: [] };
export interface LinkItem { url: string; text: string }
export const linkText = (l: LinkItem) => { if (l.text) return l.text; try { return new URL(l.url).hostname.replace(/^www\./, ""); } catch { return l.url; } };
/** What's in an extra column, as something to sort by. Empty sorts last. */
export function extraValue(c: Card, col: ColumnDef): string | number {
  const v = c.extra[col.id];
  if (col.kind === "number") return typeof v === "number" ? v : Infinity;
  if (col.kind === "check") return v ? 0 : 1;
  if (v == null) return "\uffff";
  return col.kind === "links" ? linkText((v as LinkItem[])[0]!).toLowerCase() : String(v).toLowerCase();
}
export interface Board {
  id: string; slug: string; name: string; /** "sub" is a sub-team added with "+ New sub-team" (not in Crew Roster), "board" one made there with Other boards ticked. */ kind: "subteam" | "sub" | "board" | "project"; subteam: string | null; season: string; color: string;
  /** Finished work gets checked (off while the team has no "Waiting for a check" status). */
  review: boolean; review_setting: boolean; staff_only: boolean; archived: boolean; manages: boolean; managers: string[]; groups: GroupInfo[]; columns: ColumnDef[];
  open: number; blocked: number; late: number; help: number;
  /** Projects: what's linked from other boards. `sum` counts those tasks in too; on a sub-team board it's just its own. */
  links?: { board: string; group: string | null; task: string | null }[] | null;
  sum?: { open: number; blocked: number; late: number; help: number; done: number; total: number } | null;
}
export interface Person { id: string; name: string; username: string; role: string; subteams: string[] | null }
export interface Counts { open: number; overdue: number; review: number; help: number; blocked: number; next: { n: number; title: string; due: string | null } | null }
export interface Settings { review_subteam: boolean; review_project: boolean; late_days: number; due_hour: number; /** How long delete buttons are held, in milliseconds. */ hold_ms?: number }
export interface Boot {
  me: string; student: boolean; staff: boolean; lead: boolean; /** The team admin. */ admin: boolean; subteams: string[] | null; perms: TskPerm[]; season: string;
  statuses: Status[]; boards: Board[]; people: Person[]; settings: Settings; counts: Counts;
}
/** What's kept about a board that was deleted for good. */
export interface DeletedBoard {
  id: string; name: string; color: string; season: string; subteam: string | null; made_at: string; made_by: string | null; deleted_at: string; deleted_by: string | null;
  tasks: { n: number; title: string; status: string; done: boolean; group: string | null; sub: boolean; who: string[] }[];
}
export interface Label { id: string; name: string; color: string }
export interface Blocker { id: string; kind: "task" | "purchase" | "text"; label: string; at: string; n: number | null }
/** Training a task asks for: a module or a badge. */
export interface Need { module?: string; badge?: string; name: string; slug?: string }
export interface Repeat { every: "day" | "week" | "month"; n: number }
export const repeatText = (r: Repeat) => (r.n === 1 ? `Every ${r.every}` : `Every ${r.n} ${r.every}s`);
export interface Card {
  id: string; n: number; board: string; status: string; title: string; priority: Priority; size: string | null; start: string | null; due: string | null;
  /** `runs`: you run its group, or it's a subtask of something you're on, so you can change it. `lead`: you run its group. `del`: you may delete it. `up` is the task above it. */
  group: string | null; gname: { name: string; color: string } | null; parent: string | null; up: { n: number; title: string } | null; rank: number; runs: boolean; lead: boolean; del: boolean; subs: number; subs_done: number;
  /** Other people who added subtasks to it. */
  subs_by?: string[];
  /** Projects it's linked to by itself, not through its group. */
  projects?: string[];
  /** Missing in a copy saved before 0073. */
  needs?: Need[]; repeat?: Repeat | null;
  /** While finished or in review: the status it had before, which unticking puts back. */
  was: string | null;
  /** What's in the Notes, Links and added columns, by column id. */
  extra: Record<string, unknown>;
  pos: number; status_at: string; closed_at: string | null; created_by: string | null; who: string[]; labels: Label[]; done: number; steps: number;
  comments: number; files: number; blockers: Blocker[]; help: { at: string; by: string | null; note: string | null; taker: string | null } | null;
}
export interface Step { id: string; text: string; done: boolean; by: string | null }
export interface Comment { id: string; by: string | null; body: string; at: string; edited: boolean }
export interface Attachment { id: string; path: string; name: string; mime: string | null; size: number | null; by: string | null }
/** A part from Inventory. `free` is null for people who can't open Inventory. */
export interface PartOption { id: string; code: string; ipn: string | null; name: string; unit: string; free: number | null }
export interface TaskPart extends PartOption { qty: number }
export interface EventOption { id: string; title: string; at: string }
/** One task inside a template. `due` is days after the start. Season tasks also name a sub-team and a group. */
export interface TemplateTask { title: string; body?: string; priority?: Priority; size?: string; due?: number; steps?: string[]; labels?: string[]; needs?: { module?: string; badge?: string }[]; parts?: { part: string; qty: number }[]; subs?: TemplateTask[]; board?: string; group?: string; extra?: Record<string, unknown> }
export type Template = { id: string; name: string; /** Null: the whole team's. */ board: string | null; edits: boolean } & ({ kind: "task"; payload: TemplateTask } | { kind: "season"; payload: { tasks: TemplateTask[] } });
export interface Screen { id: string; name: string; boards: string[]; seconds: number; paired: boolean; seen: string | null }
export interface FundingStep { id: string; item: string; title: string; label: string; due: string | null }
/** The other end of a dependency. `n` is null when it's on a board this person can't see. `id` is the link's. */
export interface Dep { id: string; n: number | null; title: string; board?: string; status?: string; start?: string | null; due?: string | null; done: boolean; who: string[]; edits: boolean }
export interface TaskDetail extends Card {
  /** Tasks this one waits for, and tasks waiting for it. Missing in a copy saved before 0074. */
  after?: Dep[]; before?: Dep[];
  body: string; created_at: string; closed_by: string | null; works: boolean; depth: number; subtasks: Card[]; board_labels: Label[]; checklist: Step[];
  /** Who hasn't done the training it asks for, by person. Missing in a copy saved before 0073, like the next three. */
  missing?: Record<string, string[]>; parts?: TaskPart[]; event?: EventOption | null;
  commits?: { sha: string; url: string; repo: string; author: string; message: string; at: string }[];
  blocks: { n: number; title: string; who: string | null }[]; thread: Comment[]; attachments: Attachment[]; activity: { at: string; by: string | null; what: string }[];
}
/** Something deleted from a board, kept for a while so it can be put back. */
export interface TrashItem {
  id: string; kind: "task" | "group" | "column" | "label" | "file"; name: string; by: string | null; at: string;
  /** A task's number (or the number and title of the task a file was on), its subtasks and who made it. */
  n: number | null; subs: number | null; task: string | null; made: string | null;
  /** How many tasks a group held, or a column or label was used on. */
  tasks: number | null;
}
export type BlockerInput = { kind: "task"; task: number } | { kind: "purchase"; purchase: string } | { kind: "text"; text: string };

export const tsk = (n: number) => `TSK-${n}`;
/** "TSK-142", or the link on a printed task card. */
export const taskFromScan = (raw: string) => { const m = raw.trim().match(/^tsk-?\s*(\d{1,9})$/i) ?? raw.match(/\/portal\/tasks\/t\/(\d{1,9})(?:[/?#]|$)/); return m ? Number(m[1]) : null; };
export const taskHref = (n: number) => `/portal/tasks/t/${n}`;
export const boardHref = (slug: string) => `/portal/tasks/b/${slug}`;
export const kindOf = (statuses: Status[], id: string): Kind => statuses.find((s) => s.id === id)?.kind ?? "ready";
export const firstOf = (statuses: Status[], k: Kind) => statuses.find((s) => s.kind === k) ?? null;

/** Unfinished tasks it has to wait for. */
export const waitsFor = (c: Pick<Card, "blockers">) => c.blockers.filter((b) => b.kind === "task");
/** "TSK-5 can't start until TSK-6 is done", or null when nothing holds it. */
export function waitText(c: Pick<Card, "blockers" | "n">): string | null {
  const w = waitsFor(c);
  return w.length ? `${tsk(c.n)} can't start until ${w[0]!.n ? tsk(w[0]!.n) : "another task"}${w.length > 1 ? ` and ${w.length - 1} more` : ""} ${w.length > 1 ? "are" : "is"} done` : null;
}
export const shortDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** May this person move the card to that status? Same rules as tsk_move(). */
export function canMove(boot: Pick<Boot, "me" | "staff" | "statuses">, board: Pick<Board, "manages" | "review">, c: Pick<Card, "who" | "status" | "runs" | "lead" | "parent" | "blockers">, to: Status): boolean {
  const mine = c.who.includes(boot.me) || (c.runs && !c.lead);
  const manages = board.manages || c.runs;
  // The main task gets the check, not each of its subtasks.
  const review = board.review && !c.parent;
  if (!manages && !mine) return false;
  if (to.id === c.status) return true;
  const was = kindOf(boot.statuses, c.status);
  if (["active", "review", "done"].includes(to.kind) && ["idea", "ready", "blocked"].includes(was) && waitsFor(c).length) return false;
  if (to.kind === "done" && was !== "done" && review && (!manages || (mine && !boot.staff))) return false;
  if (!manages && (was === "idea" || to.kind === "idea")) return false;
  if (!manages && was === "done" && review) return false;
  return true;
}

/** Where ticking a task's box sends it: finished, or a check when its board does that. Unticking (`back`) puts it back where it was. */
export function tickTo(boot: Pick<Boot, "me" | "staff" | "statuses">, board: Pick<Board, "manages" | "review" | "archived"> | undefined, c: Card): { s: Status; back: boolean } | null {
  if (!board || board.archived) return null;
  const may = (s: Status | null | undefined) => (s && s.id !== c.status && canMove(boot, board, c, s) ? s : null);
  const on = c.closed_at ? null : may(firstOf(boot.statuses, "done")) ?? (kindOf(boot.statuses, c.status) === "review" ? null : may(firstOf(boot.statuses, "review")));
  if (on) return { s: on, back: false };
  if (!c.closed_at && kindOf(boot.statuses, c.status) !== "review") return null;
  const old = may(boot.statuses.find((s) => s.id === c.was)) ?? may(firstOf(boot.statuses, "active")) ?? may(firstOf(boot.statuses, "ready"));
  return old && { s: old, back: true };
}

// ---------------------------------------------------------------- groups
export interface GroupState { done: number; total: number; pct: number; label: string; color: string; why: string }
/** A group's progress and status, from its tasks and subtasks. Suggestions nobody has accepted don't count. */
export function groupState(cards: Card[], older: number, statuses: Status[], today: string): GroupState {
  const kinds = new Map(statuses.map((s) => [s.id, s.kind]));
  const list = cards.filter((c) => kinds.get(c.status) !== "idea");
  const open = list.filter((c) => !c.closed_at);
  const n = (k: Kind) => open.filter((c) => kinds.get(c.status) === k).length;
  const total = list.length + older, done = total - open.length;
  const late = open.filter((c) => c.due && c.due < today).length;
  const [label, color, why] =
    !total ? ["No tasks yet", "#475569", "Add a task to get going"]
    : !open.length ? ["Done", "#15803d", "Everything is finished"]
    : late ? ["Behind", "#b91c1c", `${late} task${late === 1 ? " is" : "s are"} late`]
    : n("blocked") === open.length ? ["On hold", "#7c3aed", "Everything left is blocked"]
    : n("review") === open.length ? ["Ready for review", "#b45309", "Everything left is waiting for a check"]
    : done || n("ready") < open.length ? ["In progress", "#1d4ed8", `${open.length} left to do`]
    : ["Not started", "#475569", "Nobody has started a task yet"];
  // Never shows 100% while something is open.
  return { done, total, pct: total ? Math.floor((done / total) * 100) : 0, label: label!, color: color!, why: why! };
}

/** A task with subtasks shows how they're going, like a group does. Null: its own status says it better. */
export function subState(c: Card, under: Card[], statuses: Status[], today: string): GroupState | null {
  const own = kindOf(statuses, c.status);
  if (!under.length || own === "idea" || own === "blocked" || own === "review" || own === "done") return null;
  const st = groupState(under, 0, statuses, today);
  if (c.due && c.due < today) return { ...st, label: "Behind", color: "#b91c1c", why: "This task is late" };
  return st.done === st.total || st.label === "Not started" ? null : st;
}

// ---------------------------------------------------------------- dates (plain YYYY-MM-DD, team time)
export const todayCT = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
export function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
const dow = (ymd: string) => new Date(`${ymd}T12:00:00Z`).getUTCDay();
/** The next date on that weekday, today included. */
export const nextDow = (today: string, day: number) => addDays(today, (day - dow(today) + 7) % 7);

export function dueLabel(due: string, today: string): { text: string; tone: "late" | "soon" | "" } {
  const d = daysBetween(today, due);
  if (d < 0) return { text: d === -1 ? "1 day late" : `${-d} days late`, tone: "late" };
  if (d === 0) return { text: "Today", tone: "soon" };
  if (d === 1) return { text: "Tomorrow", tone: "soon" };
  const date = new Date(`${due}T12:00:00Z`);
  return { text: date.toLocaleDateString("en-US", d < 7 ? { weekday: "short", timeZone: "UTC" } : { month: "short", day: "numeric", timeZone: "UTC" }), tone: "" };
}

/** "3 h", "2 days": how long something has been waiting. */
export function waited(iso: string, now = Date.now()): string {
  const m = Math.max(1, Math.round((now - Date.parse(iso)) / 60000));
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? "1 day" : `${d} days`;
}

export type Group = "Overdue" | "Today" | "This week" | "Later" | "No due date";
export function groupOf(due: string | null, today: string): Group {
  if (!due) return "No due date";
  const d = daysBetween(today, due);
  return d < 0 ? "Overdue" : d === 0 ? "Today" : d < 7 ? "This week" : "Later";
}
export const GROUPS: Group[] = ["Overdue", "Today", "This week", "Later", "No due date"];

const PRI_RANK: Record<Priority, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
export type Sort = "board" | "due" | "priority";
export function sortCards(cards: Card[], sort: Sort): Card[] {
  const due = (c: Card) => c.due ?? "9999";
  return [...cards].sort((a, b) =>
    (sort === "due" ? due(a).localeCompare(due(b)) || PRI_RANK[a.priority] - PRI_RANK[b.priority]
      : sort === "priority" ? PRI_RANK[a.priority] - PRI_RANK[b.priority] || due(a).localeCompare(due(b)) : 0) || a.pos - b.pos || a.n - b.n);
}

// ---------------------------------------------------------------- quick add: "Cut tube @leo #machining !fri !high"
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
export interface Quick { title: string; who: string[]; labels: string[]; due: string | null; priority: Priority | null }

export function parseQuick(text: string, people: Pick<Person, "id" | "name" | "username">[], me: string, today: string): Quick {
  const q: Quick = { title: "", who: [], labels: [], due: null, priority: null };
  const rest = text.trim().split(/\s+/).filter((w) => {
    const v = w.slice(1).toLowerCase();
    if (!v) return true;
    if (w[0] === "@") {
      const hits = people.filter((p) => p.username.toLowerCase() === v);
      const found = v === "me" ? me : (hits.length ? hits : people.filter((p) => p.name.toLowerCase().split(/\s+/)[0] === v)).map((p) => p.id);
      // Two people called Sam: leave "@sam" in the title so it's clear nobody was picked.
      if (typeof found === "string" || found.length === 1) { q.who.push(typeof found === "string" ? found : found[0]!); return false; }
    } else if (w[0] === "#" && !/^\d+$/.test(v)) {
      q.labels.push(w.slice(1).replace(/_/g, " "));
      return false;
    } else if (w[0] === "!") {
      const day = DAYS.indexOf(v.slice(0, 3));
      const md = v.match(/^(\d{1,2})\/(\d{1,2})$/);
      if (v === "low" || v === "high" || v === "urgent") q.priority = v;
      else if (v === "today") q.due = today;
      else if (v === "tomorrow" || v === "tmr") q.due = addDays(today, 1);
      else if (day >= 0 && v.length >= 3 && ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"][day]!.startsWith(v)) q.due = nextDow(today, day);
      else if (md) {
        const mk = (y: number) => `${y}-${md[1]!.padStart(2, "0")}-${md[2]!.padStart(2, "0")}`;
        const y = Number(today.slice(0, 4));
        const d = mk(y) < today ? mk(y + 1) : mk(y);
        if (Number.isNaN(Date.parse(`${d}T12:00:00Z`)) || new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) !== d) return true;
        q.due = d;
      } else return true;
      return false;
    }
    return true;
  });
  q.title = rest.join(" ");
  q.who = Array.from(new Set(q.who));
  return q;
}

/** People named with "@Full Name" in a comment. */
export const mentionsIn = (body: string, people: Person[]) => people.filter((p) => body.includes(`@${p.name}`)).map((p) => p.id);

export const ALERT_KINDS: { key: string; label: string }[] = [
  { key: "assigned", label: "I'm given a task" },
  { key: "comment", label: "Someone comments on my task or mentions me" },
  { key: "help", label: "Someone needs help on a board I run, or help is on the way to me" },
  { key: "unblocked", label: "What my task was waiting on is done or arrived" },
  { key: "due", label: "My task is due tomorrow" },
  { key: "overdue", label: "A task is late" },
  { key: "review", label: "A task is ready for me to check, or mine was sent back" },
  { key: "idea", label: "Someone suggests a task on a board I run" },
  { key: "report", label: "Someone reports a problem with the website, if I run the Website feedback board" },
];
