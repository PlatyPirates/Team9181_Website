// Who's coming and who's out, worked out in the browser from cal_attendance (0108). Safe to import from client components.
import { DateTime } from "luxon";
import { CAL_TZ, type CalendarCategory, type CalendarGroup, type GridEvent } from "./types";

export type AwayKind = "away" | "late" | "early" | "online";
/** What someone can answer for one event. null = no answer, which counts as coming. */
export type Answer = "yes" | "maybe" | AwayKind;

interface AwayRow { id: string; who: string; event: string | null; occ: string | null; from: string | null; to: string | null; kind: AwayKind; at: string | null; note: string | null; /** Missing until the latest 0108 is run. */ shared?: boolean }
export interface AttendanceData {
  people: { id: string; name: string; /** Parents and alumni: only counted when they answer. */ guest: boolean; /** Not there if the roles couldn't be read. */ side?: Side }[];
  groups: Record<string, string[]>;
  away: AwayRow[];
  answers: { who: string; event: string; occ: string; say: "yes" | "no" | "maybe" }[];
}

/** Leads are coaches, so they're with the mentors. */
export type Side = "student" | "mentor" | "parent";
export const SIDES: { key: Side; one: string; many: string }[] = [
  { key: "student", one: "student", many: "students" }, { key: "mentor", one: "mentor", many: "mentors" }, { key: "parent", one: "parent", many: "parents" },
];
export interface Person { id: string; name: string; /** First name, with the last initial if someone else has the same one. */ short: string; side?: Side; initials: string; hue: number }
/** yes = coming, part = there for some of it or online. sure = they answered, instead of being assumed. */
export interface Status { is: "yes" | "no" | "maybe" | "part"; why: string; sure: boolean; answer: Answer | null; at: string | null; note: string | null; /** The team can see the note. */ shared: boolean }
export type Entry = Person & Status;
export interface Summary { out: Entry[]; part: Entry[]; maybe: Entry[]; coming: Entry[]; total: number }
export interface DayOut extends Person { why: string; id: string; row: string; from: string; to: string; note: string | null }

const noteOf = (r: AwayRow) => ({ note: r.note, shared: r.shared ?? false });

export type AskEvent = Pick<GridEvent, "eventId" | "occurrence" | "title" | "start" | "end" | "allDay" | "recurring" | "status" | "isPrivate" | "categoryId" | "groupIds">;

export const ymd = (iso: string | number) => (typeof iso === "number" ? DateTime.fromMillis(iso) : DateTime.fromISO(iso)).setZone(CAL_TZ).toFormat("yyyy-MM-dd");
export const addDays = (d: string, n: number) => DateTime.fromISO(d, { zone: "utc" }).plus({ days: n }).toFormat("yyyy-MM-dd");
export const shortDay = (d: string) => DateTime.fromISO(d, { zone: "utc" }).toFormat("MMM d");
export const longDay = (d: string) => DateTime.fromISO(d, { zone: "utc" }).toFormat("ccc, MMM d");
export const clock = (t: string) => DateTime.fromFormat(t, "HH:mm").toFormat("h:mm a").replace(":00", "");
export const span = (a: string, b: string) => (a === b ? shortDay(a) : a.slice(0, 7) === b.slice(0, 7) ? `${shortDay(a)} to ${Number(b.slice(8))}` : `${shortDay(a)} to ${shortDay(b)}`);

const initials = (name: string) => {
  const w = name.trim().split(/\s+/);
  return ((w[0]?.[0] ?? "?") + (w.length > 1 ? w[w.length - 1][0] : w[0]?.[1] ?? "")).toUpperCase();
};
/** First names. Two people with the same one get their last initial, or the full name if that's the same too. */
export function shortNames(names: string[]): string[] {
  const parts = names.map((n) => {
    const w = n.trim().split(/\s+/), first = (w[0] ?? "").replace(/^\p{Ll}/u, (c) => c.toUpperCase());
    return { first, initial: w.length > 1 ? `${first} ${w[w.length - 1][0].toUpperCase()}.` : first };
  });
  const count = (list: string[]) => list.reduce((m, x) => m.set(x.toLowerCase(), (m.get(x.toLowerCase()) ?? 0) + 1), new Map<string, number>());
  const firsts = count(parts.map((p) => p.first)), initialed = count(parts.map((p) => p.initial));
  return parts.map((p, i) => (firsts.get(p.first.toLowerCase()) === 1 ? p.first : initialed.get(p.initial.toLowerCase()) === 1 ? p.initial : names[i]));
}
const at = (day: string, t: string) => DateTime.fromISO(`${day}T${t}`, { zone: CAL_TZ }).toMillis();

export class Attendance {
  people = new Map<string, Person>();
  private members: string[] = [];
  private ranges = new Map<string, AwayRow[]>();
  private notices = new Map<string, Map<string, AwayRow>>();
  private says = new Map<string, Map<string, "yes" | "no" | "maybe">>();
  private groups: Record<string, string[]>;
  private kinds: Map<string, string>;
  private quiet: Set<string>;
  private sums = new Map<string, Summary>();
  private days = new Map<string, DayOut[]>();

  constructor(data: AttendanceData, groups: CalendarGroup[], categories: CalendarCategory[]) {
    this.groups = data.groups;
    this.kinds = new Map(groups.map((g) => [g.id, g.kind]));
    this.quiet = new Set(categories.filter((c) => c.ask_coming === false).map((c) => c.id));
    const short = shortNames(data.people.map((p) => p.name));
    data.people.forEach((p, i) => {
      // Neighbours on the list get colors far apart.
      this.people.set(p.id, { id: p.id, name: p.name, short: short[i], side: p.side, initials: initials(p.name), hue: Math.round((i * 137.5) % 360) });
      if (!p.guest) this.members.push(p.id);
    });
    const put = <V,>(m: Map<string, Map<string, V>>, k: string, who: string, v: V) => { if (!m.has(k)) m.set(k, new Map()); m.get(k)!.set(who, v); };
    for (const a of data.away) {
      if (a.event) {
        put(this.notices, `${a.event}|${Date.parse(a.occ!)}`, a.who, a);
        put(this.notices, a.event, a.who, a); // an event that doesn't repeat has one answer, even after it's moved
      } else this.ranges.set(a.who, [...(this.ranges.get(a.who) ?? []), a]);
    }
    for (const r of data.answers) put(this.says, `${r.event}|${r.occ ? Date.parse(r.occ) : ""}`, r.who, r.say);
  }

  /** Does this event ask who's coming? */
  asks(e: AskEvent): boolean {
    return !e.isPrivate && e.status === "approved" && !(e.categoryId && this.quiet.has(e.categoryId))
      && !/^\W*cancell?ed\b/i.test(e.title) && e.groupIds.some((g) => (this.kinds.get(g) ?? "public") !== "public");
  }

  expected(e: AskEvent): Set<string> {
    const ids = e.groupIds.some((g) => this.kinds.get(g) === "all_members") ? this.members : e.groupIds.flatMap((g) => this.groups[g] ?? []);
    return new Set(ids.filter((id) => this.people.has(id)));
  }

  status(who: string, e: AskEvent): Status {
    const base = { sure: false, answer: null, at: null, note: null, shared: false };
    const key = e.recurring ? `${e.eventId}|${Date.parse(e.occurrence)}` : e.eventId;
    const n = this.notices.get(key)?.get(who);
    if (n) {
      const why = n.kind === "away" ? "Just this event" : n.kind === "online" ? "Joining online" : n.kind === "late" ? `Coming late${n.at ? `, ${clock(n.at)}` : ""}` : `Leaving early${n.at ? `, ${clock(n.at)}` : ""}`;
      return { is: n.kind === "away" ? "no" : "part", why, sure: true, answer: n.kind, at: n.at, note: n.note, shared: n.shared ?? false };
    }
    const say = this.says.get(e.recurring ? key : `${e.eventId}|`)?.get(who);
    if (say === "no") return { ...base, is: "no", why: "Just this event", sure: true, answer: "away" };
    if (say === "maybe") return { ...base, is: "maybe", why: "Not sure yet", sure: true, answer: "maybe" };
    if (say === "yes") return { ...base, is: "yes", why: "Said they're coming", sure: true, answer: "yes" };

    const first = ymd(e.start), last = ymd(Date.parse(e.end) - 1);
    const rows = (this.ranges.get(who) ?? []).filter((r) => r.from! <= last && r.to! >= first);
    if (!rows.length) return { ...base, is: "yes", why: "" };
    const start = Date.parse(e.start), end = Date.parse(e.end);
    let gone = 0, days = 0, part: Status | null = null, all: AwayRow | null = null;
    for (let d = first; d <= last && days < 60; d = addDays(d, 1), days++) {
      const today = rows.filter((r) => r.from! <= d && r.to! >= d);
      const full = today.find((r) => r.kind === "away");
      if (full) { gone++; all ??= full; continue; }
      for (const r of today) {
        if (r.kind === "online") { part ??= { ...base, is: "part", why: "Joining online", ...noteOf(r) }; continue; }
        if (!r.at) continue;
        const t = at(d, r.at);
        const label = r.kind === "early" ? `Out from ${clock(r.at)}` : `Out until ${clock(r.at)}`;
        if (e.allDay || first !== last) { part ??= { ...base, is: "part", why: label, ...noteOf(r) }; continue; }
        if (r.kind === "early" ? start >= t : end <= t) { gone++; all ??= r; break; }
        if (r.kind === "early" ? end > t : start < t) part ??= { ...base, is: "part", why: label, ...noteOf(r) };
      }
    }
    if (all && gone >= days) {
      const why = all.kind === "early" ? `Out from ${clock(all.at!)}` : all.kind === "late" ? `Out until ${clock(all.at!)}` : all.from === all.to ? "Out all day" : `Out ${span(all.from!, all.to!)}`;
      return { ...base, is: "no", why, ...noteOf(all) };
    }
    if (all) return { ...base, is: "part", why: `Out ${span(all.from!, all.to!)}`, ...noteOf(all) };
    return part ?? { ...base, is: "yes", why: "" };
  }

  summary(e: AskEvent): Summary {
    const k = `${e.eventId}|${e.occurrence}`;
    const had = this.sums.get(k);
    if (had) return had;
    const who = this.expected(e);
    const key = e.recurring ? `${e.eventId}|${Date.parse(e.occurrence)}` : e.eventId;
    for (const id of [...(this.says.get(e.recurring ? key : `${e.eventId}|`)?.keys() ?? []), ...(this.notices.get(key)?.keys() ?? [])]) if (this.people.has(id)) who.add(id);
    const s: Summary = { out: [], part: [], maybe: [], coming: [], total: who.size };
    for (const p of this.people.values()) {
      if (!who.has(p.id)) continue;
      const st = this.status(p.id, e);
      s[st.is === "no" ? "out" : st.is === "part" ? "part" : st.is === "maybe" ? "maybe" : "coming"].push({ ...p, ...st });
    }
    this.sums.set(k, s);
    return s;
  }

  /** Everyone who blocked out this day, or part of it. Longest absences first. */
  out(day: string): DayOut[] {
    const had = this.days.get(day);
    if (had) return had;
    const list: DayOut[] = [];
    for (const [who, rows] of this.ranges) {
      const p = this.people.get(who);
      const on = rows.filter((r) => r.kind !== "online" && r.from! <= day && r.to! >= day);
      const r = on.find((x) => x.kind === "away") ?? on[0];
      if (!p || !r) continue;
      const time = r.at && r.kind !== "away" ? (r.kind === "early" ? `From ${clock(r.at)}` : `Until ${clock(r.at)}`) : "";
      list.push({ ...p, row: r.id, from: r.from!, to: r.to!, note: r.note, why: [time, r.from !== r.to ? span(r.from!, r.to!) : time ? "" : "All day"].filter(Boolean).join(", ") });
    }
    list.sort((a, b) => a.from.localeCompare(b.from) || b.to.localeCompare(a.to) || a.name.localeCompare(b.name));
    this.days.set(day, list);
    return list;
  }

  /** The blocked-out dates someone has from a day on. */
  blocks(who: string, from: string) {
    return (this.ranges.get(who) ?? []).filter((r) => r.to! >= from).sort((a, b) => a.from!.localeCompare(b.from!));
  }

  /** One line per person, on the same line all week (Sunday to Saturday). */
  lanes(day: string): (DayOut | null)[] {
    const sunday = addDays(day, -(DateTime.fromISO(day, { zone: "utc" }).weekday % 7));
    const lane = new Map<string, number>();
    for (let d = sunday, i = 0; i < 7; d = addDays(d, 1), i++) {
      const list = this.out(d);
      const taken = new Set(list.flatMap((p) => (lane.has(p.id) ? [lane.get(p.id)!] : [])));
      for (const p of list) {
        if (lane.has(p.id)) continue;
        let n = 0;
        while (taken.has(n)) n++;
        taken.add(n);
        lane.set(p.id, n);
      }
      if (d === day) {
        const row: (DayOut | null)[] = Array(list.length ? Math.max(...list.map((p) => lane.get(p.id)!)) + 1 : 0).fill(null);
        for (const p of list) row[lane.get(p.id)!] = p;
        return row;
      }
    }
    return [];
  }
}

// ---------------------------------------------------------------- how it looks

export type OutStyle = "band" | "lines" | "initials" | "off";
type Pair = [day: number, event: number];
/** mine = the ✓ ✕ ? button on events. The pairs are sizes in px: under the date, and on events. */
export interface OutLook { style: OutStyle; mine: boolean; band: Pair; lines: Pair; initials: Pair }
/** Phones and computers each keep their own. */
export interface OutLooks { wide: OutLook; phone: OutLook }

export const OUT_STYLES: { value: OutStyle; label: string; hint: string }[] = [
  { value: "band", label: "Band", hint: "One bar under the date, stronger when more people are out, and a count on each event." },
  { value: "lines", label: "Lines", hint: "A thin line for each person under the date, and marks down the side of each event." },
  { value: "initials", label: "Initials", hint: "Initials of who's out under the date and on events." },
  { value: "off", label: "Hide", hint: "Nothing on the calendar. Open an event to see who's coming." },
];
export const OUT_SIZES: Record<Exclude<OutStyle, "off">, { label: string; min: number; max: number }[]> = {
  band: [{ label: "Bar height", min: 2, max: 16 }, { label: "Count on events", min: 8, max: 20 }],
  lines: [{ label: "Line height", min: 1, max: 12 }, { label: "Marks on events", min: 2, max: 20 }],
  initials: [{ label: "Initials under the date", min: 11, max: 36 }, { label: "Initials on events", min: 10, max: 32 }],
};
export const DEFAULT_OUT: OutLooks = {
  wide: { style: "band", mine: true, band: [6, 11], lines: [4, 7], initials: [20, 18] },
  phone: { style: "band", mine: true, band: [4, 9], lines: [2, 4], initials: [14, 12] },
};

/** Reads a saved look. Anything missing or out of range falls back. */
export function asOutLooks(v: unknown, base: OutLooks = DEFAULT_OUT): OutLooks {
  const one = (raw: unknown, b: OutLook): OutLook => {
    const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const pair = (k: "band" | "lines" | "initials"): Pair => [0, 1].map((i) => {
      const n = Array.isArray(o[k]) ? Number((o[k] as unknown[])[i]) : NaN;
      return Number.isFinite(n) ? Math.min(OUT_SIZES[k][i].max, Math.max(OUT_SIZES[k][i].min, Math.round(n))) : b[k][i];
    }) as Pair;
    return {
      style: OUT_STYLES.some((s) => s.value === o.style) ? (o.style as OutStyle) : b.style,
      mine: typeof o.mine === "boolean" ? o.mine : b.mine,
      band: pair("band"), lines: pair("lines"), initials: pair("initials"),
    };
  };
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return { wide: one(o.wide, base.wide), phone: one(o.phone, base.phone) };
}
