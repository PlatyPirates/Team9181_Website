// Checklists: what the browser, the projector and the server share. The rules live in 0124_checklists.sql.
import { DateTime } from "luxon";
import { similarTitles } from "@/lib/events";

export const CHK_PERMS = ["view", "tick", "run_subteam", "run_all", "templates", "delete_lists", "screens", "settings", "manage_permissions"] as const;
export type ChkPerm = (typeof CHK_PERMS)[number];
export const BASE = "/portal/checklists";
export const listHref = (id: string, item?: string) => `${BASE}/l/${id}${item ? `?item=${item}` : ""}`;

export interface Person { id: string; name: string; role: string; subteams: string[] | null }
export interface Settings { assigned_only: boolean; remind_day: boolean; remind_hours: number }
export interface Boot {
  me: string; staff: boolean; subteams: string[] | null; perms: ChkPerm[]; people: Person[]; settings: Settings;
  inventory: boolean; tasks: boolean; counts: { mine: number; stuck: number };
}
export type Stuck = "lost" | "broken" | "more" | "help";
export const STUCK: Record<Stuck, { pick: string; is: string; fixed: string }> = {
  lost: { pick: "Can't find it", is: "Can't find it", fixed: "Found it" },
  broken: { pick: "It's broken", is: "Broken", fixed: "Fixed" },
  more: { pick: "We need more", is: "We need more", fixed: "Got enough" },
  help: { pick: "I need help", is: "Needs help", fixed: "Sorted out" },
};
export type Gone = "used" | "left" | "skip";
export const GONE: Record<Gone, string> = { used: "Used up", left: "Left there", skip: "Not needed this time" };
export type State = "done" | "gone" | "skip" | "stuck" | "open";

export interface Round { id: string; name: string; due: string | null }
export interface RoundCount extends Round { total: number; done: number; stuck: number; must: number }
export interface Mark { qty: number; done: boolean; by?: string; at?: string; gone?: Gone; stuck?: Stuck; note?: string; sby?: string; sat?: string; task?: number }
export interface Photo { id: string; round: string; path: string; by: string | null; at: string; waiting?: boolean }
export interface PartRef { id: string; code: string; name: string; bin: string | null }
/** Whose job an item is, for the person looking: named, their sub-team's, nobody's, or someone else's. */
export type Whose = "direct" | "team" | "free" | "other";
export interface Item {
  id: string; section: string; title: string; count: number; optional: boolean; photo: boolean; note: string | null; bin: string | null; part: PartRef | null;
  subteam: string | null; assigned_only: boolean | null; who: string[]; whose: Whose; marks: Record<string, Mark>; photos: Photo[];
}
export interface Section { id: string; name: string; subteam: string | null; who: string[] }
/** A team event, or one date on the Calendar. */
export interface EventLink { kind: "event" | "cal"; id: string; /** '' or the original start of that date. */ occ: string; title: string; start: string; end: string; opens?: boolean }
export const linkKey = (k: Pick<EventLink, "kind" | "id" | "occ">) => `${k.kind}|${k.id}|${k.occ}`;
/** `links` is missing until 0125 has been run. */
export interface About { links?: EventLink[]; event: { id: string; title: string; start: string; end: string; opens: boolean } | null; cal: { id: string; title: string; occ: string; start: string } | null }
export interface Card extends About {
  id: string; title: string; rounds: RoundCount[]; cur: string; runs: boolean; subteam: string | null; staff_only: boolean; created_at: string; finished_at: string | null;
  auto: boolean; template: string | null; who: string[];
}
export interface List extends Card {
  people_only: boolean; assigned_only: boolean; ticks: boolean; created_by: string | null; finished_by: string | null; finish_reason: string | null; next_note: string | null;
  runners: string[]; bosses: string[]; from: { id: string; name: string; edits: boolean } | null; sections: Section[]; items: Item[];
}
export type MyList = Card & { assigned_only: boolean; items: (Item & { in: string })[] };
export interface Home { lists: Card[]; stuck: { item: string; list: string; title: string; on: string; round: string; kind: Stuck; note: string | null; by: string | null; at: string }[] }
export interface LogRow { id: number; by: string | null; at: string; body: string; item: string | null }

/** When a round is due, counted from the start or end of what the list is for. Without a time it's the event's own. */
export interface DueRule { from: "start" | "end"; days: number; time: string | null }
export interface DraftItem { id?: string; title: string; count: number; optional: boolean; photo: boolean; note: string | null; bin: string | null; part: PartRef | null; subteam: string | null; assigned_only: boolean | null; who: string[] }
export interface DraftSection { id?: string; name: string; subteam: string | null; who: string[]; items: DraftItem[] }
export interface Template {
  id: string; name: string; about: string | null; rounds: { id: string; name: string; due: DueRule | null }[]; sections: DraftSection[]; offer: "all" | "competition" | "outreach" | "none";
  staff_only: boolean; assigned_only: boolean; editors: string[]; cal: string | null; cal_title: string | null; edits: boolean; used: number; updated_at: string; notes: { list: string; at: string; note: string }[];
}
export const OFFERS = [["all", "Any team event"], ["competition", "Competitions"], ["outreach", "Outreach and service"], ["none", "No events"]] as const;

// ---------------------------------------------------------------- where an item stands (the same as chk_states)
export function stateOf(i: Pick<Item, "marks">, round: string, rounds: { id: string }[]): State {
  const m = i.marks[round];
  if (m?.done) return "done";
  if (m?.gone === "used" || m?.gone === "left") return "gone";
  // "Not needed" in one round leaves it out of the later ones too.
  for (const r of rounds) { if (i.marks[r.id]?.gone === "skip") return "skip"; if (r.id === round) break; }
  return m?.stuck ? "stuck" : "open";
}
export const isOpen = (s: State) => s === "open" || s === "stuck";
export function countOf(items: Pick<Item, "marks" | "optional">[], round: string, rounds: { id: string }[]) {
  const c = { total: 0, done: 0, stuck: 0, must: 0, optional: 0 };
  for (const i of items) {
    const s = stateOf(i, round, rounds);
    if (s === "skip") continue;
    c.total++;
    if (!isOpen(s)) { c.done++; continue; }
    if (s === "stuck") c.stuck++;
    if (i.optional) c.optional++; else c.must++;
  }
  return c;
}
/** May this person check it off? The database has the last word. */
export const mayTick = (i: Item, l: { assigned_only: boolean; runs: boolean }) => !(i.assigned_only ?? l.assigned_only) || l.runs || i.whose !== "other";
/** A photo is asked for in the first round only. */
export const needsPhoto = (i: Item, round: string, rounds: { id: string }[]) => i.photo && rounds[0]?.id === round && !i.photos.some((p) => p.round === round);
export const binOf = (i: { bin: string | null; part?: PartRef | null }) => i.bin ?? i.part?.bin ?? null;

// ---------------------------------------------------------------- words
const TZ = "America/Chicago";
const at = (iso: string) => DateTime.fromISO(iso, { zone: "utc" }).setZone(TZ);
const clock = (d: DateTime) => d.toFormat(d.minute ? "h:mm a" : "h a");
/** "Leo T." */
export const short = (name: string | undefined) => { const w = (name ?? "Someone").trim().split(/\s+/); return w.length > 1 ? `${w[0]} ${w[w.length - 1]![0]}.` : w[0]!; };
/** "6:10 PM" today, "Mar 2, 6:10 PM" before that. */
export const stamp = (iso: string) => { const d = at(iso); return d.hasSame(DateTime.now().setZone(TZ), "day") ? d.toFormat("h:mm a") : d.toFormat("LLL d, h:mm a"); };
/** "Today, 8 PM", "Fri, Mar 5, 8 PM" */
export function dueText(iso: string): string {
  const d = at(iso), now = DateTime.now().setZone(TZ);
  const day = d.hasSame(now, "day") ? "Today" : d.hasSame(now.plus({ days: 1 }), "day") ? "Tomorrow" : d.toFormat("ccc, LLL d");
  return `${day}, ${clock(d)}`;
}
export const isLate = (iso: string | null) => !!iso && Date.parse(iso) < Date.now();
/** "Mar 6 to 8" */
export function dates(start: string, end: string): string {
  const s = at(start), e = at(end);
  if (s.hasSame(e, "day")) return s.toFormat("LLL d");
  return `${s.toFormat("LLL d")} to ${e.toFormat(s.hasSame(e, "month") ? "d" : "LLL d")}`;
}
export const dayOf = (iso: string) => at(iso).toFormat("ccc, LLL d");
/** What a list is for, soonest first. */
export const linksOf = (a: About): EventLink[] => a.links ?? (a.event ? [{ kind: "event", occ: "", ...a.event }] : a.cal ? [{ kind: "cal", ...a.cal, end: a.cal.start }] : []);
/** "Space City, Mar 6 to 8", "Shop night, Jan 5, and 2 more" */
export const linksText = (l: EventLink[]) => (l.length ? `${l[0]!.title}, ${dates(l[0]!.start, l[0]!.end)}${l.length > 1 ? `, and ${l.length - 1} more` : ""}` : "");
export const aboutText = (a: About) => { const l = linksOf(a); return l.length ? `For ${linksText(l)}` : null; };
// Words that say what kind of list it is, not what it's for.
const LIST_WORDS = new Set(["list", "checklist", "pack", "packing", "packup", "up", "kit", "prep", "setup", "set", "tear", "down", "teardown", "bring", "home", "load", "the", "a", "an", "and", "at", "for", "of", "in", "on", "to", "with", "team", "event", "our"]);
const wordsOf = (t: string) => [...new Set(t.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 1 && !LIST_WORDS.has(w) && !/^\d{1,2}$/.test(w)))];
/** Events this name sounds like, best first: one date of each, the soonest. */
export function soundsLike(name: string, events: EventLink[], not: EventLink[]): EventLink[] {
  const mine = wordsOf(name);
  if (!mine.length) return [];
  const out = new Map<string, { e: EventLink; score: number }>();
  for (const e of events) {
    if (out.has(e.title) || not.some((n) => n.id === e.id || n.title === e.title)) continue;
    const its = wordsOf(e.title), hit = its.filter((w) => mine.some((m) => m === w || similarTitles(m, w)));
    // One shared word is enough only when it's most of either name, and not a short one.
    const score = hit.length / Math.max(1, Math.min(its.length, mine.length));
    if (score >= 0.6 && (hit.length > 1 || (hit[0]?.length ?? 0) >= 5)) out.set(e.title, { e, score: score + hit.length / 10 });
  }
  return [...out.values()].sort((a, b) => b.score - a.score).slice(0, 2).map((x) => x.e);
}
/** A round's due time, worked out like chk_due(). */
export function dueFrom(rule: DueRule | null, start: string, end: string): string | null {
  if (!rule) return null;
  let d = at(rule.from === "end" ? end : start).plus({ days: rule.days || 0 });
  if (rule.time) { const [h, m] = rule.time.split(":").map(Number); d = d.startOf("day").set({ hour: h ?? 0, minute: m ?? 0 }); }
  return d.toUTC().toISO();
}
export function ruleText(r: DueRule | null): string {
  if (!r) return "No due time";
  const n = Math.abs(r.days), edge = r.from === "end" ? "it ends" : "it starts";
  const day = !n ? `The day ${edge}` : `${n} day${n === 1 ? "" : "s"} ${r.days < 0 ? "before" : "after"} ${edge}`;
  return r.time ? `${day}, ${clock(DateTime.fromFormat(r.time, "HH:mm"))}` : n ? day : `When ${edge}`;
}

// ---------------------------------------------------------------- a pasted list
export const blankItem = (title = ""): DraftItem => ({ title, count: 1, optional: false, photo: false, note: null, bin: null, part: null, subteam: null, assigned_only: null, who: [] });
export const blankSection = (name = ""): DraftSection => ({ name, subteam: null, who: [], items: [] });
/** One item a line. "8 x batteries" or "batteries x8" sets how many. A line ending in ":" or starting with "#" starts a section. */
export function readPaste(text: string): DraftSection[] {
  const out: DraftSection[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const head = /^\s*#+\s*(.+?)\s*$/.exec(raw)?.[1] ?? /^\s*([^-*•\s].*?):\s*$/.exec(raw)?.[1];
    if (head) { out.push(blankSection(head.replace(/:$/, "").slice(0, 80))); continue; }
    let line = raw.replace(/^\s*(?:[-*•☐☑✓]|\[[ xX]?\]|\d+[.)])\s*/, "").replace(/^\[[ xX]?\]\s*/, "").trim();
    if (!line) continue;
    let count = 1;
    const a = /^(\d{1,3})\s*[x×]\s+(.+)$/i.exec(line) ?? /^(\d{1,3})\s*[x×](?=[A-Z])(.+)$/.exec(line), b = /^(.+?)[\s,(]+[x×]\s*(\d{1,3})\)?$/i.exec(line);
    if (a) { count = Number(a[1]); line = a[2]!; } else if (b) { count = Number(b[2]); line = b[1]!; }
    if (!out.length) out.push(blankSection("Everything"));
    out[out.length - 1]!.items.push({ ...blankItem(line.slice(0, 160)), count: Math.max(1, count) });
  }
  return out.filter((s) => s.items.length);
}

// ---------------------------------------------------------------- the buildspace screen
export interface TvMark { state: State; qty?: number; by?: string; at?: string; stuck?: Stuck; note?: string; sby?: string }
export interface TvItem { id: string; section: string; title: string; count: number; optional: boolean; bin: string | null; who: string | null; marks: Record<string, TvMark> }
export interface TvList extends About { id: string; title: string; rounds: RoundCount[]; cur: string; finished: boolean; sections: { id: string; name: string; who: string | null }[]; items: TvItem[] }
export interface TvState { ok: true; name: string | null; seconds: number; lists: TvList[] }
export interface Screen { id: string; name: string; lists: string[]; seconds: number; paired: boolean; seen: string | null }
