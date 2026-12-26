// Scouting: shapes and rules shared by the offline app (/scout) and the portal pages.
// What the database enforces is in supabase/migrations/0075_scouting.sql.

export const SCT_PERMS = ["open_app", "see_data", "manage_event", "packs", "tablets", "manage_permissions"] as const;
export type SctPerm = (typeof SCT_PERMS)[number];

// ---------------------------------------------------------------- season packs
export const Q_TYPES = {
  counter: "Counter", stopwatch: "Stopwatch", yesno: "Yes / no", one: "Pick one", many: "Pick several", rating: "Rating, 1 to 5",
  text: "Short text", number: "Number", spot: "Starting spot", path: "Drawn path", activity: "What it's doing (timed)",
} as const;
export type QType = keyof typeof Q_TYPES;

export interface Option { id: string; label: string; points?: number; /** Activity only: ask which opponent is being defended. */ defends?: boolean }
export interface Question {
  id: string;
  type: QType;
  label: string;
  help?: string;
  /** Counter buttons, e.g. [1, 5, 10]. */
  steps?: number[];
  /** Points each (counter) or for "yes". Options carry their own. */
  points?: number;
  options?: Option[];
  /** Shown big, for the thing scouts tap most. */
  big?: boolean;
  /** Red outline, for problems. */
  alert?: boolean;
  hidden?: boolean;
}

export const STEPS = [
  { key: "start", label: "Start" }, { key: "auto", label: "Auto" }, { key: "teleop", label: "Teleop" }, { key: "end", label: "Endgame" }, { key: "notes", label: "Notes" },
] as const;
export type Step = (typeof STEPS)[number]["key"];
export interface Period { id: string; label: string; seconds: number; step: "auto" | "teleop" | "end"; note?: string }

export interface Pack {
  game: string;
  /** Time order. The first one starts when the scout taps Start match. */
  timing: Period[];
  match: Record<Step, Question[]>;
  pit: { id: string; title: string; qs: Question[] }[];
  /** drawing: a built-in sketch. image: the team's own picture (blue on the left), which wins if set. turn: how red's half matches blue's. */
  field: { drawing: "rebuilt" | "plain"; image: string | null; turn: "rotate" | "mirror" };
}

export const allQuestions = (p: Pack): Question[] => [...STEPS.flatMap((s) => p.match[s.key] ?? []), ...p.pit.flatMap((s) => s.qs)];
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => (b % 36).toString(36)).join("");

// ---------------------------------------------------------------- answers
export type Pt = [number, number];
/** p: x,y pairs after the starting spot. s: stops, with what happened there. Field units: 1000 long, 500 wide, blue wall at x = 0. */
export interface PathValue { p: number[]; s: [number, number, string][] }
/** Seconds per activity, and per opponent defended. on/who/since only while it's running. */
export interface ActivityValue { t: Record<string, number>; vs: Record<string, number>; on?: string; who?: string; since?: number }
export interface WatchValue { t: number; since?: number }
export type Answer = number | string | string[] | Pt | PathValue | ActivityValue | WatchValue;
export type Answers = Record<string, Answer>;

/** Adds the time since it was started, up to `until` (the end of the match). */
export function settleActivity(v: ActivityValue, now: number, until = Infinity): ActivityValue {
  if (!v.on || !v.since) return v;
  const add = Math.max(0, (Math.min(now, until) - v.since) / 1000);
  const t = { ...v.t, [v.on]: (v.t[v.on] ?? 0) + add };
  const vs = v.who ? { ...v.vs, [v.who]: (v.vs[v.who] ?? 0) + add } : v.vs;
  return { t, vs };
}
export const settleWatch = (v: WatchValue, now: number, until = Infinity): WatchValue =>
  v.since ? { t: v.t + Math.max(0, (Math.min(now, until) - v.since) / 1000) } : v;

const roundAll = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, n]) => [k, Math.round(n)] as const).filter(([, n]) => n > 0));

/** What's sent: clocks stopped, whole seconds, nothing empty. */
export function finish(qs: Question[], a: Answers, now: number, until = Infinity): Answers {
  const out: Answers = {};
  for (const q of qs) {
    let v = a[q.id];
    if (v === undefined || v === "" || (Array.isArray(v) && !v.length)) continue;
    if (q.type === "activity") { const x = settleActivity(v as ActivityValue, now, until); v = { t: roundAll(x.t), vs: roundAll(x.vs) }; if (!Object.keys(v.t).length) continue; }
    if (q.type === "stopwatch") { v = { t: Math.round(settleWatch(v as WatchValue, now, until).t) }; if (!v.t) continue; }
    if (q.type === "path" && !(v as PathValue).p.length && !(v as PathValue).s.length) continue;
    if (q.type === "text") v = String(v).trim();
    out[q.id] = v;
  }
  return out;
}

/** Points the scout's counts add up to. */
export function points(qs: Question[], a: Answers): number {
  let n = 0;
  for (const q of qs) {
    const v = a[q.id];
    if (v === undefined) continue;
    if (q.type === "counter" || q.type === "number") n += Number(v) * (q.points ?? 0);
    else if (q.type === "yesno") n += v ? q.points ?? 0 : 0;
    else if (q.type === "one") n += q.options?.find((o) => o.id === v)?.points ?? 0;
    else if (q.type === "many") for (const id of v as string[]) n += q.options?.find((o) => o.id === id)?.points ?? 0;
  }
  return n;
}

export function answerText(q: Question, v: Answer | undefined): string {
  if (v === undefined || v === null) return "–";
  const opt = (id: string) => q.options?.find((o) => o.id === id)?.label ?? id;
  switch (q.type) {
    case "yesno": return v ? "Yes" : "No";
    case "one": return opt(String(v));
    case "many": return (v as string[]).map(opt).join(", ");
    case "rating": return `${v} of 5`;
    case "stopwatch": return `${(v as WatchValue).t} s`;
    case "activity": {
      const a = v as ActivityValue;
      const vs = Object.entries(a.vs).map(([t, s]) => `${t} for ${s} s`);
      return Object.entries(a.t).map(([k, s]) => `${opt(k)} ${s} s`).join(", ") + (vs.length ? ` (defended ${vs.join(", ")})` : "");
    }
    case "spot": case "path": return "See the field";
    default: return String(v);
  }
}

// ---------------------------------------------------------------- the field
export const otherSide = ([x, y]: Pt, turn: "rotate" | "mirror"): Pt => (turn === "mirror" ? [1000 - x, y] : [1000 - x, 500 - y]);

/** Drops points a finger-drawn line doesn't need (Ramer-Douglas-Peucker). */
export function thin(pts: Pt[], slack = 5): Pt[] {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0]!, pts[pts.length - 1]!];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let far = 0, at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x, y] = pts[i]!;
    const d = len ? Math.abs((b[0] - a[0]) * (a[1] - y) - (a[0] - x) * (b[1] - a[1])) / len : Math.hypot(x - a[0], y - a[1]);
    if (d > far) { far = d; at = i; }
  }
  if (far <= slack) return [a, b];
  return [...thin(pts.slice(0, at + 1), slack).slice(0, -1), ...thin(pts.slice(at), slack)];
}

// ---------------------------------------------------------------- matches, teams, entries
export const STATIONS = ["r1", "r2", "r3", "b1", "b2", "b3"] as const;
export type Station = (typeof STATIONS)[number];
export const stationName = (s: string) => `${s[0] === "r" ? "Red" : "Blue"}${s[1] ? ` ${s[1]}` : ""}`;
export type Match = [key: string, teams: number[], time: string | null];
export const matchName = (k: string) => `${{ p: "Practice", q: "Match", e: "Playoff" }[k[0] as "p" | "q" | "e"] ?? ""} ${k.slice(1)}`;
export const matchSort = (a: string, b: string) => "pqe".indexOf(a[0]!) - "pqe".indexOf(b[0]!) || Number(a.slice(1)) - Number(b.slice(1));

export interface Bundle {
  hash: string;
  event: { id: string; name: string; code: string | null; starts: string | null; ends: string | null };
  teams: [number, string | null][];
  matches: Match[];
  pack: { id: string; version: number; data: Pack } | null;
  scouts: [id: string, name: string][];
}

export interface Entry {
  id: string;
  event: string;
  kind: "match" | "pit" | "notes";
  match: string | null;
  team: number | null;
  station: string | null;
  scout: string | null;
  name: string;
  pack: string | null;
  packv: number | null;
  data: Record<string, unknown>;
  replaces: string | null;
  /** When it was finished, by the device's clock (ms). */
  at: number;
}
export const entryTitle = (e: Pick<Entry, "kind" | "match" | "team" | "station">) =>
  e.kind === "pit" ? `Pit · Team ${e.team}` : `${matchName(e.match ?? "")} · ${stationName(e.station ?? "")}${e.kind === "notes" ? " alliance notes" : ` · Team ${e.team}`}`;

/** Lines copied from the event's schedule page or a spreadsheet: a match, maybe a time, then Red 1 to 3 and Blue 1 to 3. */
export function parseSchedule(text: string): { matches: Match[]; bad: string[] } {
  const matches: Match[] = [], bad: string[] = [], seen = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line) continue;
    // The line ends in numbers: six teams, then the two scores if it's been played. A match number with
    // no time after it joins them at the front. FIRST marks surrogates with a star.
    const m = line.match(/^(.*?)((?:[\s,|]+\d{1,5}\*?){6,})[\s,|]*$/);
    const nums = m?.[2]!.match(/\d+/g) ?? [];
    if (!m || nums.length > 9 || (nums.length % 2 && Number(nums[0]) > 999)) { if (/\d/.test(line) && !/red ?1/i.test(line)) bad.push(line); continue; }
    const first = nums.length % 2;
    const head = first ? `${m[1]} ${nums[0]}` : m[1]!;
    const teams = nums.slice(first, first + 6).map(Number);
    const time = head.match(/(?:\b(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\b[ ,]*)?(?:\d{1,2}\/\d{1,2}(?:\/\d{2,4})?[ ,-]*)?\b\d{1,2}:\d{2}(?::\d{2})?(?: ?[ap]m)?/i)?.[0] ?? null;
    const rest = time ? head.replace(time, " ") : head;
    const num = rest.match(/(\d{1,3})(?!.*\d)/)?.[1];
    if (!num || !Number(num) || teams.some((t) => !t) || new Set(teams).size < 6) { bad.push(line); continue; }
    const level = /prac|^\W*p\d/i.test(rest) ? "p" : /playoff|elim|final|semi|^\W*[es]f?\d/i.test(rest) ? "e" : "q";
    const key = `${level}${Number(num)}`;
    if (seen.has(key)) { bad.push(line); continue; }
    seen.add(key);
    matches.push([key, teams, time?.replace(/\s+/g, " ").trim() ?? null]);
  }
  return { matches, bad };
}

/** "9181 Platy Pirates" per line, or just numbers. */
export function parseTeams(text: string): [number, string][] {
  const out = new Map<number, string>();
  for (const line of text.split(/\r?\n/)) {
    if (/^[\d\s,]+$/.test(line)) { for (const n of line.match(/\d+/g) ?? []) if (Number(n) > 0 && Number(n) < 100000) out.set(Number(n), out.get(Number(n)) ?? ""); continue; }
    const m = line.match(/^\W*(\d{1,5})[\s,:|–-]+(.*)$/);
    if (m && Number(m[1])) out.set(Number(m[1]), m[2]!.trim().replace(/^"|"$/g, "").slice(0, 80));
  }
  return [...out].sort((a, b) => a[0] - b[0]);
}
