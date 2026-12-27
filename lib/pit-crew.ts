// Pit Crew (/pit-crew): robot problems, the before-match checklist and repair history. Shapes, and how a change looks before
// the portal has it. What the database enforces is in supabase/migrations/0104_pit_crew.sql.
import type { Pit, Row } from "./match-day";

export type Severity = "stop" | "care" | "time";
export const SEVERITY: Record<Severity, { label: string; hint: string; color: string }> = {
  stop: { label: "Can't play", hint: "The robot can't go on the field like this", color: "#b91c1c" },
  care: { label: "Play with care", hint: "It can play, but the drivers have to know", color: "#b45309" },
  time: { label: "Fix when there's time", hint: "It doesn't change how we play", color: "#1d4ed8" },
};
export const SEVERITIES = Object.keys(SEVERITY) as Severity[];

export interface ProblemNote { id: string; kind: "note" | "photo" | "part"; body: string | null; path: string | null; qty: number | null; /** Taken out of Inventory. */ stock: boolean; by: string | null; at: string }
export interface Problem {
  id: string; event: string | null; eventName: string | null; match: string | null; title: string; detail: string | null; area: string | null; severity: Severity;
  /** waiting: a member's report that nobody on the pit crew has accepted yet. */
  status: "waiting" | "open" | "fixed" | "declined";
  who: string[]; by: string | null; at: string; decidedBy: string | null; reason: string | null; fixedAt: string | null; fixedBy: string | null; fix: string | null;
  task: { n: number; done: boolean } | null; notes: ProblemNote[];
}
export interface Person { id: string; name: string; drive: boolean }
export interface Crew {
  me: string;
  /** Null on a paired tablet. */
  id: string | null;
  can: { view: boolean; edit: boolean; approve: boolean; /** May see the pit screen. */ pit: boolean; stock: boolean; tasks: boolean };
  event: { id: string; name: string; starts: string | null; ends: string | null } | null;
  /** Our matches at the current event, in order. */
  matches: string[];
  areas: string[];
  /** This person's own reports. */
  mine: Problem[];
  // Only for those who may see Pit Crew:
  problems?: Problem[]; items?: { id: string; text: string }[]; ticks?: [match: string, item: string, by: string | null][]; people?: Person[];
}

/** One change. `at` is when it was made on the device (ms). */
export type Change =
  | { k: "add"; problem: string; title: string; detail: string; area: string; severity: Severity; match: string | null; event: string | null }
  | { k: "edit"; problem: string; title: string; detail: string; area: string; severity: Severity; match: string | null }
  | { k: "take"; problem: string; person: string; on: boolean }
  | { k: "fix"; problem: string; on: boolean; note?: string }
  | { k: "note"; problem: string; text: string }
  | { k: "part"; problem: string; part: string | null; name: string; qty: number; stock: boolean }
  | { k: "photo"; problem: string; path: string }
  | { k: "approve"; problem: string; severity: Severity; area: string }
  | { k: "decline"; problem: string; reason: string; /** It's already on the list as this one. */ same?: string }
  | { k: "tick"; event: string; match: string; item: string; on: boolean }
  | { k: "use"; event: string; match: string; battery: string | null; before: number | null; after: number | null; trouble: string[]; note: string | null };
export type Op = Change & { id: string; at: number };

const RANK: Record<Severity, number> = { stop: 0, care: 1, time: 2 };
/** Worst first, then the oldest. */
export const byWorst = (a: Problem, b: Problem) => RANK[a.severity] - RANK[b.severity] || a.at.localeCompare(b.at);

/** The last copy from the portal with the changes that are still on this device. */
export function applyOps(crew: Crew, ops: Op[]): Crew {
  if (!ops.length) return crew;
  let problems = crew.problems, mine = crew.mine, ticks = crew.ticks;
  const change = (id: string, f: (p: Problem) => Problem) => { problems = problems?.map((p) => (p.id === id ? f(p) : p)); mine = mine.map((p) => (p.id === id ? f(p) : p)); };
  for (const o of ops) {
    const at = new Date(o.at).toISOString(), by = crew.me;
    const add = (n: Pick<ProblemNote, "kind"> & Partial<ProblemNote>) => (p: Problem): Problem => (p.notes.some((x) => x.id === o.id) ? p : { ...p, notes: [...p.notes, { id: o.id, body: null, path: null, qty: null, stock: false, by, at, ...n }] });
    switch (o.k) {
      case "add": {
        const p: Problem = { id: o.problem, event: o.event, eventName: o.event && o.event === crew.event?.id ? crew.event.name : null, match: o.match, title: o.title, detail: o.detail || null, area: o.area || null, severity: o.severity, status: crew.can.edit ? "open" : "waiting", who: [], by, at, decidedBy: null, reason: null, fixedAt: null, fixedBy: null, fix: null, task: null, notes: [] };
        if (crew.can.edit) { if (problems && !problems.some((x) => x.id === p.id)) problems = [p, ...problems]; } else if (!mine.some((x) => x.id === p.id)) mine = [p, ...mine];
        break;
      }
      case "edit": change(o.problem, (p) => ({ ...p, title: o.title, detail: o.detail || null, area: o.area || null, severity: o.severity, match: o.match })); break;
      case "take": change(o.problem, (p) => ({ ...p, who: [...p.who.filter((x) => x !== o.person), ...(o.on ? [o.person] : [])] })); break;
      case "fix": change(o.problem, (p) => (o.on ? { ...p, status: "fixed", fixedAt: at, fixedBy: by, fix: o.note || null } : { ...p, status: "open", fixedAt: null, fixedBy: null })); break;
      case "note": change(o.problem, add({ kind: "note", body: o.text })); break;
      case "part": change(o.problem, add({ kind: "part", body: o.name, qty: o.qty, stock: o.stock })); break;
      case "approve": change(o.problem, (p) => ({ ...p, status: "open", decidedBy: by, severity: o.severity, area: o.area || p.area })); break;
      case "decline": change(o.problem, (p) => ({ ...p, status: "declined", decidedBy: by, reason: o.reason || null })); break;
      case "tick": ticks = [...(ticks ?? []).filter((t) => t[0] !== o.match || t[1] !== o.item), ...(o.on ? [[o.match, o.item, by] as [string, string, string]] : [])]; break;
    }
  }
  return { ...crew, problems, mine, ticks };
}
/** The same for the batteries, which come with the pit screen's data. */
export function applyUses(pit: Pit, ops: Op[]): Pit {
  let uses = pit.uses;
  for (const o of ops) if (o.k === "use") uses = [...(o.battery ? [{ event: o.event, eventName: pit.day?.name ?? "", match: o.match, battery: o.battery, before: o.before, after: o.after, trouble: o.trouble, note: o.note, by: pit.who, at: new Date(o.at).toISOString() }] : []), ...uses.filter((u) => u.event !== o.event || u.match !== o.match)];
  return { ...pit, uses };
}

/** How long the robot stays in the pit: until our next match queues. */
export function pitTime(next: Row | undefined, now: number): { text: string; tone: "calm" | "soon" | "now" } | null {
  if (!next) return null;
  if (next.state !== "later" && next.state !== "soon") return { text: next.state === "field" ? "On the field" : next.state === "deck" ? "On deck now" : "Queue now", tone: "now" };
  const t = next.queue ?? next.start;
  if (t === null) return null;
  const m = Math.max(0, Math.round((t - now) / 60_000));
  const text = m >= 1440 ? `${Math.round(m / 1440)} ${m < 2160 ? "day" : "days"}` : m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`;
  return { text: `${next.est ? "~" : ""}${text}`, tone: m <= 15 ? "soon" : "calm" };
}

/** Which parts of the robot break most, over every problem there is. */
export function byArea(problems: Problem[]): { area: string; all: number; open: number }[] {
  const m = new Map<string, { area: string; all: number; open: number }>();
  for (const p of problems) {
    if (p.status !== "open" && p.status !== "fixed") continue;
    const area = p.area ?? "No part picked", x = m.get(area) ?? { area, all: 0, open: 0 };
    x.all++; if (p.status === "open") x.open++;
    m.set(area, x);
  }
  return [...m.values()].sort((a, b) => b.all - a.all || a.area.localeCompare(b.area));
}
