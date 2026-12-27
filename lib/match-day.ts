// Our matches at an event, for the Match day panel and the pit screen: which one is next, and when to be where.
import type { Live, LiveState } from "./nexus";
import { videoEmbed } from "./training";
import { OUR_TEAM, matchName, plannedTime, type Match } from "./scouting";

export interface Clock { k: string; at: number; by: string | null }
export interface Day { id: string; name: string; starts: string | null; ends: string | null; active: boolean; stream?: string | null; /** Every match with a planned time, in order. */ times?: [key: string, label: string][]; /** When a match really started, the latest one we know. */ clock?: Clock | null; /** It has an event code. */ linked?: boolean; /** Our Nexus QR code is kept with it. */ handout?: boolean; matches: Match[]; teams: Record<string, string> }
export interface Row { key: string | null; name: string; red: number[]; blue: number[]; state: LiveState; planned: string | null; queue: number | null; deck: number | null; field: number | null; start: number | null; /** Worked out from the schedule, not from Nexus. */ est?: boolean }

// Nexus's own guide: the first call is about 15 minutes before a match, the last one about 7.
const M = 60_000, QUEUE = 15 * M, DECK = 7 * M, FIELD = 2 * M;
/** A longer wait than this between two matches is a break, and a break makes up for some of a delay. */
const BREAK = 25 * M;
const dayOf = (t: number) => new Date(t).toDateString();

/** When every match should start: as planned, moved by how late or early the latest known match started. */
export function expected(day: Pick<Day, "starts" | "times" | "clock">): Map<string, { start: number; planned: number; over: boolean }> {
  const all = (day.times ?? []).flatMap(([k, label]) => { const t = plannedTime(label, day.starts); return t ? [{ k, t }] : []; }).sort((a, b) => a.t - b.t);
  const c = day.clock, at = c ? all.findIndex((x) => x.k === c.k) : -1;
  // A clock from another day says nothing about this one.
  const real = c && at >= 0 && dayOf(c.at) === dayOf(all[at]!.t);
  let late = 0;
  return new Map(all.map(({ k, t }, i) => {
    if (real && i === at) late = c.at - t;
    else if (real && i > at) {
      const gap = t - all[i - 1]!.t;
      if (dayOf(t) !== dayOf(all[i - 1]!.t)) late = 0;
      // Matches don't start early after a break, and a break takes up to half its length off a delay.
      else if (gap > BREAK) late = Math.max(0, late - gap / 2);
    }
    return [k, { start: t + late, planned: t, over: !!real && i < at }];
  }));
}

/** Live matches when Nexus has them, otherwise estimates from the saved schedule. */
export function dayRows(day: Day, live: Live | null, now: number): Row[] {
  if (live?.ours.length) return live.ours.map((m) => ({ ...m, planned: null }));
  const when = expected({ ...day, times: day.times ?? day.matches.flatMap(([k, , label]) => (label ? [[k, label] as [string, string]] : [])) });
  return day.matches.map(([k, t, label]) => {
    const x = when.get(k), start = x?.start ?? null, till = start === null ? Infinity : start - now;
    // A planned match counts as played 10 minutes after its time: events run late more often than early.
    return { key: k, name: matchName(k), red: t.slice(0, 3), blue: t.slice(3), planned: label, start, est: true,
      state: x?.over || till < -10 * M ? "done" : till <= FIELD ? "field" : till <= DECK ? "deck" : till <= QUEUE ? "queue" : "later",
      queue: start && start - QUEUE, deck: start && start - DECK, field: start && start - FIELD };
  });
}

export const clock = (t: number) => new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
/** A time as the screens show it: estimates get a ~, and another day gets its name. */
export const when = (t: number, now: number, est?: boolean) => `${est ? "~" : ""}${dayOf(t) === dayOf(now) ? "" : `${new Date(t).toLocaleDateString("en-US", { weekday: "short" })} `}${clock(t)}`;
export const inMinutes = (t: number, now: number) => Math.round((t - now) / 60_000);
/** "12 min", "1 h 5 min", or null when it's past or more than a day away. */
export function until(t: number | null, now: number): string | null {
  const m = t === null ? 0 : inMinutes(t, now);
  return m <= 0 || m >= 1440 ? null : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
}
export const isRed = (r: Pick<Row, "red">) => r.red.includes(OUR_TEAM);
export const station = (r: Row) => `${isRed(r) ? "Red" : "Blue"} ${(isRed(r) ? r.red : r.blue).indexOf(OUR_TEAM) + 1}`;
export const RED_BG = "#b91c1c", BLUE_BG = "#1d4ed8";
export const colorOf = (r: Pick<Row, "red">) => (isRed(r) ? RED_BG : BLUE_BG);
/** Nexus answers older than this are marked as maybe old. */
export const STALE = 10 * 60_000;

/** A YouTube link as an address the player can show, starting muted because browsers only allow that. Null if it isn't one. */
export function streamEmbed(url: string): string | null {
  const u = /^https?:/i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
  const channel = u.match(/^https?:\/\/(?:www\.|m\.)?youtube\.com\/channel\/(UC[\w-]{22})(?:[/?]|$)/i)?.[1];
  if (channel) return `https://www.youtube-nocookie.com/embed/live_stream?channel=${channel}&autoplay=1&mute=1&playsinline=1`;
  const video = videoEmbed(u);
  return video?.startsWith("https://www.youtube-nocookie.com/") ? `${video}&autoplay=1&mute=1&playsinline=1` : null;
}

/** What to do about a match right now, in a few words. */
export function callFor(r: Row, now: number): { title: string; big: string; small: string | null } {
  if (r.est && r.start && r.queue && r.state !== "done") {
    const match = `match about ${when(r.start, now)}`;
    if (r.state === "field") return { title: "By our estimate", big: "Playing", small: match };
    if (r.state === "deck") return { title: "By our estimate", big: "On deck", small: `Robot should be at the field · ${match}` };
    if (r.state === "queue") return { title: "By our estimate", big: "Go to the queue", small: match };
    const left = until(r.queue, now);
    return left ? { title: "Estimated time until we queue", big: left, small: `queue about ${when(r.queue, now)} · ${match}` } : { title: "Planned match time", big: when(r.start, now), small: null };
  }
  switch (r.state) {
    case "field": return { title: "On the field now", big: "Playing", small: r.start && r.start > now ? `starts about ${clock(r.start)}` : null };
    case "deck": return { title: "On deck now", big: "On deck", small: `Robot should be at the field${r.field ? ` · on the field about ${clock(r.field)}` : ""}` };
    case "queue": return { title: "Queuing now", big: "Go to the queue", small: r.deck ? `on deck about ${clock(r.deck)}` : null };
    case "done": return { title: "Played", big: "Done", small: r.start ? `about ${clock(r.start)}` : r.planned };
    default: {
      if (r.queue) return { title: r.state === "soon" ? "Queuing soon" : "Time until we queue", big: until(r.queue, now) ?? "Any minute", small: `queue about ${clock(r.queue)}` };
      const left = until(r.start, now);
      return { title: "Planned match time", big: left ?? (r.start ? clock(r.start) : r.planned ?? "Not set"), small: left && r.start ? `match at ${clock(r.start)}` : null };
    }
  }
}

// ---------------------------------------------------------------- batteries
export type BatteryStatus = "ok" | "watch" | "out";
export interface Battery { id: string; label: string; status: BatteryStatus; note: string | null }
export interface BatteryUse { event: string; eventName: string; match: string; battery: string; before: number | null; after: number | null; trouble: string[]; note: string | null; by: string | null; at: string }
export interface Pit { who: string; /** Robot problems that aren't fixed. Only the number, because people walking by can read the screen. */ problems?: number; /** Missing before migration 0104. */ can?: { crew: boolean; batteries: boolean }; day: Day | null; batteries: Battery[]; uses: BatteryUse[] }
export const STATUS: Record<BatteryStatus, string> = { ok: "Good", watch: "Watch it", out: "Don't use" };
export const TROUBLE = ["Browned out", "Low after the match", "Wouldn't charge", "Loose or hot connector", "Damaged"] as const;

/** How a battery has done, and how long it has rested since our last match with it at this event. */
export function batteryFacts(b: Battery, uses: BatteryUse[], rows: Row[], event: string | undefined, now: number) {
  const mine = uses.filter((u) => u.battery === b.id);
  const rowOf = (u: BatteryUse) => (u.event === event ? rows.find((r) => r.key === u.match) : undefined);
  const played = mine.filter((u) => { const r = rowOf(u); return r ? r.state === "done" : true; });
  const ahead = mine.flatMap((u) => { const r = rowOf(u); return r && r.state !== "done" ? [r] : []; });
  const last = rows.filter((r) => r.state === "done" && mine.some((u) => u.event === event && u.match === r.key)).at(-1);
  const rest = last?.start ? Math.max(0, inMinutes(now, last.start)) : null;
  return { played: played.length, trouble: mine.filter((u) => u.trouble.length).length, ahead, last, rest, history: mine };
}

// ---------------------------------------------------------------- the demo
export const DEMO_STEPS = ["Waiting", "Queuing soon", "Queuing", "On deck", "On the field", "Between matches", "No Nexus", "All played"] as const;
const NAMES: Record<string, string> = { 9181: "Platy Pirates", 1001: "Example Robotics", 1002: "Gear Heads", 1003: "The Sprockets", 1004: "Bolt Brigade", 1005: "Circuit Breakers", 1006: "Torque Team", 1007: "Wire Wizards", 1008: "Axle Aces", 1009: "Pixel Pushers", 1010: "Rivet Riders" };
/** A made-up day around `now`, to see each state of the screens without an event. */
export function demoDay(step: number, now: number, set: Clock | null = null): { day: Day; live: Live | null } {
  const kind = DEMO_STEPS[step] ?? "Waiting";
  const teams = [[1001, 1002, 9181, 1003, 1004, 1005], [1006, 1007, 1008, 9181, 1009, 1001], [9181, 1010, 1003, 1002, 1006, 1004], [1005, 1008, 1001, 1010, 9181, 1007], [1002, 9181, 1009, 1006, 1003, 1008]];
  const nums = [6, 14, 21, 29, 37];
  // Minutes until match 14 queues; the others are spaced around it.
  const lead = { Waiting: 38, "Queuing soon": 7, Queuing: -1, "On deck": -11, "On the field": -17, "Between matches": 26, "No Nexus": 26, "All played": -400 }[kind];
  const at = kind === "Between matches" ? 2 : 1;
  const times = nums.map((_, i) => now + (lead + (i - at) * 62) * M);
  // Planned times stay put while someone looks at them, 8 minutes apart.
  const base = Math.floor(now / (30 * M)) * 30 * M + 65 * M;
  const label = (n: number) => { const d = new Date(base + (n - 14) * 8 * M); return `${d.toLocaleDateString("en-US", { weekday: "short" })} ${d.getMonth() + 1}/${d.getDate()} - ${clock(d.getTime())}`; };
  const day: Day = {
    id: "demo", name: "Demo event", starts: `${new Date(now).getFullYear()}-01-01`, ends: null, active: true, teams: NAMES,
    matches: nums.map((n, i) => [`q${n}`, teams[i]!, label(n)]), times: Array.from({ length: 40 }, (_, i) => [`q${i + 1}`, label(i + 1)]), clock: set,
  };
  if (kind === "No Nexus") return { day, live: null };
  const now_: LiveState = kind === "Queuing" ? "queue" : kind === "On deck" ? "deck" : kind === "On the field" ? "field" : kind === "Queuing soon" ? "soon" : "later";
  return {
    day,
    live: {
      event: "demo", asOf: now - 20_000, onField: kind === "On the field" ? "Match 14" : `Match ${nums[at]! - (kind === "On deck" ? 1 : kind === "Queuing" ? 2 : 4)}`, queuing: kind === "Queuing" ? "Match 14" : `Match ${nums[at]! + (kind === "On deck" ? 1 : kind === "On the field" ? 2 : -2)}`,
      news: kind === "Waiting" ? [{ text: "Lunch is from 12:00 to 1:00 PM. Pits stay open.", at: now - 12 * M }] : [],
      ours: nums.map((n, i) => ({ key: `q${n}`, name: `Match ${n}`, red: teams[i]!.slice(0, 3), blue: teams[i]!.slice(3), state: kind === "All played" || i < at ? "done" : i === at ? now_ : "later", queue: times[i]!, deck: times[i]! + 10 * M, field: times[i]! + 15 * M, start: times[i]! + 20 * M })),
    },
  };
}
export const DEMO_PIT: Pick<Pit, "batteries" | "uses"> = {
  batteries: [{ id: "b1", label: "1", status: "ok", note: null }, { id: "b2", label: "2", status: "ok", note: null }, { id: "b3", label: "3", status: "watch", note: "Bought in 2024" }, { id: "b4", label: "4", status: "ok", note: null }, { id: "b5", label: "5", status: "out", note: "Cracked case" }],
  uses: [
    { event: "demo", eventName: "Demo event", match: "q14", battery: "b2", before: 12.9, after: null, trouble: [], note: null, by: "Demo", at: "2026-01-01T12:00:00Z" },
    { event: "demo", eventName: "Demo event", match: "q6", battery: "b3", before: 12.7, after: 11.6, trouble: ["Browned out"], note: "Slow at the end", by: "Demo", at: "2026-01-01T11:00:00Z" },
  ],
};
