// Scouting: shapes and rules shared by the offline app (/scout) and the portal pages.
// What the database enforces is in supabase/migrations/0075_scouting.sql.

export const SCT_PERMS = ["open_app", "see_data", "manage_event", "shifts", "picklist", "packs", "tablets", "manage_permissions", "pit_view", "pit_edit", "pit_approve", "pit_setup", "give_drive_badge"] as const;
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
  /** Counter only: points each one gives the other alliance, for fouls. */
  costs?: number;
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
  /** Which parts of the official score to compare with, by their names there. Left out: worked out from the usual names. */
  official?: { auto?: string; teleop?: string; end?: string; bonus?: string[] };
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
export type Scores = [red: number, blue: number];
/** The playoff bracket has 13 matches, so the finals are kept as playoff 14, 15 and 16. */
const BRACKET = 13;
export const matchName = (k: string) => (k[0] === "e" && Number(k.slice(1)) > BRACKET ? `Final ${Number(k.slice(1)) - BRACKET}`
  : `${{ p: "Practice", q: "Match", e: "Playoff" }[k[0] as "p" | "q" | "e"] ?? ""} ${k.slice(1)}`);
/** "Qualification 14" → q14, "Final 1 Replay" → e14r. Null for anything else. */
export function matchKey(label: string): string | null {
  const m = label.match(/^(practice|qualification|playoff|final)\D*(\d{1,3})\b(.*)$/i);
  if (!m) return null;
  const kind = m[1]!.toLowerCase(), n = Number(m[2]);
  return `${kind[0] === "p" ? (kind === "playoff" ? "e" : "p") : kind[0] === "q" ? "q" : "e"}${kind === "final" ? BRACKET + n : n}${/replay/i.test(m[3]!) ? "r" : ""}`;
}
export const matchSort = (a: string, b: string) => "pqe".indexOf(a[0]!) - "pqe".indexOf(b[0]!) || Number(a.slice(1)) - Number(b.slice(1));

export interface Bundle {
  hash: string;
  event: { id: string; name: string; code: string | null; starts: string | null; ends: string | null };
  teams: [number, string | null][];
  matches: Match[];
  pack: { id: string; version: number; data: Pack } | null;
  scouts: [id: string, name: string][];
  /** Scouts with shifts, and who has which robot: {"q14": "0:3 1:7"} is robot 0 (Red 1) for crew[3], and so on. */
  crew?: string[];
  shifts?: Record<string, string>;
}

/** The robots each scout is down for: match key → station. */
export function shiftsOf(b: Pick<Bundle, "crew" | "shifts">, scout: string | null | undefined): Map<string, Station> {
  const i = scout ? b.crew?.indexOf(scout) ?? -1 : -1, out = new Map<string, Station>();
  if (i >= 0) for (const [k, list] of Object.entries(b.shifts ?? {})) for (const x of list.split(" ")) { const [st, who] = x.split(":").map(Number); if (who === i && STATIONS[st!]) out.set(k, STATIONS[st!]!); }
  return out;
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

export const OUR_TEAM = 9181;

/** A pasted time such as "Fri 3/20 - 10:36 AM", on this device's clock. Null when it has no date to go by. */
export function plannedTime(label: string | null, eventStarts: string | null): number | null {
  const d = label?.match(/(\d{1,2})\/(\d{1,2})/), t = label?.match(/(\d{1,2}):(\d{2})(?::\d{2})? ?([ap])?/i);
  if (!d || !t || !eventStarts) return null;
  const h = t[3] ? (Number(t[1]) % 12) + (t[3].toLowerCase() === "p" ? 12 : 0) : Number(t[1]);
  return new Date(Number(eventStarts.slice(0, 4)), Number(d[1]) - 1, Number(d[2]), h, Number(t[2])).getTime();
}

// ---------------------------------------------------------------- pasted lists
/** Links written as [text](address) become their text, and tabs that were pasted as "&#x9;" become tabs. */
const plain = (text: string) => text.replace(/&#(?:x0*9|0*9);/gi, "\t").replace(/\[([^\]]*)\]\([^)\s]*\)/g, "$1");

/** One line of a CSV file, or of a table copied from a spreadsheet. */
function cells(line: string): string[] {
  if (line.includes("\t")) return line.split("\t").map((c) => c.trim());
  return [...line.matchAll(/(?:^|,)(?:\s*"((?:[^"]|"")*)"\s*(?=,|$)|([^,]*))/g)].map((m) => (m[1] !== undefined ? m[1].replace(/""/g, '"') : m[2] ?? "").trim());
}
const heads = (c: string[]) => c.map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, "_"));
const record = (cols: string[], c: string[]) => Object.fromEntries(cols.map((h, i) => [h, c[i] ?? ""])) as Record<string, string | undefined>;

const MATCH_COLS = ["match_key", "scheduled_date", "scheduled_time", "comp_level", "match_number", "set_number", "red1", "red2", "red3", "blue1", "blue2", "blue3", "red_score", "blue_score"];
const TEAM_COLS = ["team_number", "team_name", "city", "state_prov", "country", "robot_image_url"];

/** A row with The Blue Alliance's column names. */
function matchRecord(r: Record<string, string | undefined>): PastedMatch | null {
  const id = r.match_key?.match(/_(p|qm|sf|f)(\d+)(?:m(\d+))?$/i);
  const level = (r.comp_level || id?.[1] || "").toLowerCase(), num = Number(r.match_number || id?.[3] || id?.[2]);
  // In the playoff bracket each match is its own "set", and the match number only counts replays of a tie.
  const n = level === "sf" ? Number(r.set_number || id?.[2]) : level === "f" ? BRACKET + num : num;
  const kind = { p: "p", qm: "q", sf: "e", f: "e" }[level];
  const teams = ["red1", "red2", "red3", "blue1", "blue2", "blue3"].map((c) => Number(r[c]?.match(/\d+/)?.[0]));
  if (!kind || !Number.isInteger(n) || n < 1 || n > 999 || teams.some((t) => !t) || new Set(teams).size < 6) return null;
  const d = r.scheduled_date?.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  const day = d && `${new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3])).toLocaleDateString("en-US", { weekday: "short" })} ${Number(d[2])}/${Number(d[3])}`;
  // A match that hasn't been played has no score, or -1.
  const s = [r.red_score, r.blue_score].map((x) => (x && /^\d+$/.test(x) ? Number(x) : -1)) as Scores;
  return [`${kind}${n}`, teams, [day, r.scheduled_time].filter(Boolean).join(" - ") || null, s[0] < 0 || s[1] < 0 ? null : s];
}

export type PastedMatch = [...Match, Scores | null];
/**
 * Matches copied from the event's schedule page or a spreadsheet (a match, maybe a time, Red 1 to 3, Blue 1 to 3, maybe the scores),
 * or a file with column names such as match_key, red1 and blue_score.
 */
export function parseSchedule(text: string): { matches: PastedMatch[]; bad: string[] } {
  const matches: PastedMatch[] = [], bad: string[] = [], seen = new Set<string>();
  let cols: string[] | null = null;
  const add = (line: string, m: PastedMatch | null) => { if (!m || seen.has(m[0])) bad.push(line); else { seen.add(m[0]); matches.push(m); } };
  for (const raw of plain(text).split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line) continue;
    const c = cells(raw.trim()), h = heads(c);
    if (h.includes("red1") && h.includes("blue3") && (h.includes("match_key") || h.includes("match_number"))) { cols = h; continue; }
    if (cols || /^\d{4}[a-z0-9]+_[a-z]+\d/i.test(c[0]!)) { add(line, matchRecord(record(cols ?? MATCH_COLS, c))); continue; }
    // The line ends in numbers: six teams, then the two scores if it's been played. A match number with
    // no time after it joins them at the front. FIRST marks surrogates with a star.
    const m = line.match(/^(.*?)((?:[\s,|]+\d{1,5}\*?){6,})[\s,|]*$/);
    const nums = m?.[2]!.match(/\d+/g) ?? [];
    if (!m || nums.length > 9 || (nums.length % 2 && Number(nums[0]) > 999)) { if (/\d/.test(line) && !/red ?1/i.test(line)) bad.push(line); continue; }
    const first = nums.length % 2;
    const head = first ? `${m[1]} ${nums[0]}` : m[1]!;
    const teams = nums.slice(first, first + 6).map(Number), scores = nums.slice(first + 6).map(Number);
    const time = head.match(/(?:\b(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\b[ ,]*)?(?:\d{1,2}\/\d{1,2}(?:\/\d{2,4})?[ ,-]*)?\b\d{1,2}:\d{2}(?::\d{2})?(?: ?[ap]m)?/i)?.[0] ?? null;
    const rest = time ? head.replace(time, " ") : head;
    const num = Number(rest.match(/(\d{1,3})(?!.*\d)/)?.[1]);
    if (!num || teams.some((t) => !t) || new Set(teams).size < 6) { bad.push(line); continue; }
    const level = /prac|^\W*p\d/i.test(rest) ? "p" : /playoff|elim|final|semi|^\W*[es]f?\d/i.test(rest) ? "e" : "q";
    add(line, [`${level}${/^\W*finals?\b/i.test(rest) ? BRACKET + num : num}`, teams, time?.replace(/\s+/g, " ").trim() ?? null, scores.length === 2 ? (scores as Scores) : null]);
  }
  return { matches, bad };
}

export type PastedTeam = [team: number, name: string, place: string | null, photo: string | null, logo: string | null];
/** "9181 Platy Pirates" per line, just numbers, or a file with column names such as team_number, city and robot_image_url. */
export function parseTeams(text: string): PastedTeam[] {
  const out = new Map<number, PastedTeam>();
  const put = (n: number, name = "", ...more: (string | null)[]) => { if (n > 0 && n < 100000) out.set(n, [n, name.replace(/\s+/g, " ").trim().slice(0, 80) || (out.get(n)?.[1] ?? ""), more[0] ?? null, more[1] ?? null, more[2] ?? null]); };
  const link = (v: string | undefined) => (v && /^https:\/\/[^\s"<>]+$/.test(v) ? v : null);
  let cols: string[] | null = null;
  for (const raw of plain(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^[\d\s,]+$/.test(line)) { for (const n of line.match(/\d+/g) ?? []) put(Number(n)); continue; }
    const c = cells(line), h = heads(c);
    if (h.includes("team_number")) { cols = h; continue; }
    if ((cols || (c.length === 6 && (!c[5] || link(c[5])))) && /^\d{1,5}$/.test(c[0]!)) {
      const r = record(cols ?? TEAM_COLS, c);
      put(Number(r.team_number), r.team_name ?? r.nickname ?? r.name, [r.city, r.state_prov, r.country].filter(Boolean).join(", ") || null, link(r.robot_image_url), link(r.logo_url ?? r.team_logo_url));
      continue;
    }
    const m = line.match(/^\W*(\d{1,5})[\s,:|–-]+(.*)$/);
    if (m) put(Number(m[1]), m[2]!.trim().replace(/^"|"$/g, ""));
  }
  return [...out.values()].sort((a, b) => a[0] - b[0]);
}
