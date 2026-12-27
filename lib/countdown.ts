// How countdowns and timers look: which units they count in, and the words, sizes, font and place someone picked.
import { DateTime } from "luxon";

export const UNITS = { mo: "Months", w: "Weeks", d: "Days", h: "Hours", m: "Minutes", s: "Seconds" } as const;
export type Unit = keyof typeof UNITS;
export const BRIEF: Record<Exclude<Unit, "d">, string> = { mo: "Mo", w: "Wk", h: "Hr", m: "Min", s: "Sec" };
const ORDER = Object.keys(UNITS) as Unit[];
const LUXON = { mo: "months", w: "weeks", d: "days", h: "hours", m: "minutes", s: "seconds" } as const;
const SHORT: Record<Unit, string> = { mo: "mo", w: "w", d: "d", h: "h", m: "m", s: "s" };

/** `web`: loaded from Google Fonts, like the site's own fonts, only where it's used. `steady`: its digits are all one width. */
export const FONTS: Record<string, { name: string; css: string; web?: string; steady?: boolean }> = {
  title: { name: "Portal title", css: "var(--font-display)", steady: true },
  plain: { name: "Plain", css: "var(--font-body)", steady: true },
  poppins: { name: "Modern", css: "Poppins, var(--font-body)", web: "Poppins:ital,wght@0,500;0,700;1,500;1,700" },
  bebas: { name: "Tall block", css: "'Bebas Neue', Impact, sans-serif", web: "Bebas+Neue" },
  orbitron: { name: "Digital", css: "Orbitron, var(--font-mono)", web: "Orbitron:wght@500;800" },
  mono: { name: "Typewriter", css: "var(--font-mono)", steady: true },
  pirate: { name: "Pirate", css: "'Pirata One', var(--font-display)", web: "Pirata+One" },
};
export const STYLES = { under: "Words under the numbers", beside: "Words after the numbers", short: "Short: 13d 15h 36m", clock: "Clock: 13d 15:36:45" } as const;
export const NAME_AT = { left: "Left, on the same line", right: "Right, on the same line", top: "Above", bottom: "Below", none: "Don't show it" } as const;

export interface Look {
  /** Missing: picked by the widget from how much time and room there is. */ units?: Unit[];
  style?: keyof typeof STYLES;
  /** What it's counting to, in words. */ text?: string;
  name?: keyof typeof NAME_AT;
  /** Grow until the widget is full. Off: the sizes below, smaller only when they don't fit. */ fill?: boolean;
  ts?: number; ns?: number;
  font?: string; light?: boolean; italic?: boolean; color?: "text" | "accent";
  /** 0 to 8, left to right and top to bottom. */ pos?: number;
  /** Name at one edge, time at the other. Off: side by side, placed as one group. */ apart?: boolean;
  /** Empty space at each side, and above and below, in percent of the widget. */ px?: number; py?: number;
  /** Between a name and a time on the same line. */ gap?: number;
  date?: boolean; rest?: boolean; bare?: boolean;
}
export type FullLook = Required<Omit<Look, "units" | "text">> & Pick<Look, "units" | "text">;
export const SIZE_MIN = 1, SIZE_MAX = 12, PAD_MAX = 30, GAP_MAX = 12;
const pad = (n: unknown, or: number) => (typeof n === "number" && n >= 0 && n <= PAD_MAX ? n : or);
const size = (n: unknown, or: number) => (typeof n === "number" && n >= SIZE_MIN && n <= SIZE_MAX ? n : or);
/** Fills in what wasn't picked. `d`: what this widget starts from. */
export function lookOf(l: Look | undefined, d: Look = {}): FullLook {
  const x = { ...d, ...l }, name = x.name && x.name in NAME_AT ? x.name : "top", side = name === "left" || name === "right", ts = size(x.ts, 4);
  const units = Array.isArray(x.units) ? ORDER.filter((u) => x.units!.includes(u)) : [];
  return {
    units: units.length ? units : undefined, text: typeof x.text === "string" ? x.text.trim() || undefined : undefined, name, ts, ns: size(x.ns, side ? ts : ts / 2),
    style: x.style && x.style in STYLES ? x.style : "under", fill: x.fill ?? true, font: x.font && x.font in FONTS ? x.font : "title",
    light: !!x.light, italic: !!x.italic, color: x.color === "accent" ? "accent" : "text", pos: Number.isInteger(x.pos) && x.pos! >= 0 && x.pos! <= 8 ? x.pos! : 4,
    // A line that fills the widget would touch its sides, so it starts with some air.
    apart: !!x.apart, gap: typeof x.gap === "number" && x.gap >= 0 && x.gap <= GAP_MAX ? x.gap : 3, px: pad(x.px, side ? 5 : 0), py: pad(x.py, 0), date: x.date ?? true, rest: x.rest ?? true, bare: !!x.bare,
  };
}

export interface Part { u: Unit; n: string; word: string }
const part = (u: Unit, n: number, pad: boolean): Part => ({ u, n: pad ? String(n).padStart(2, "0") : n.toLocaleString("en-US", { maximumFractionDigits: 1 }), word: n === 1 ? UNITS[u].slice(0, -1) : UNITS[u] });

/** The units a countdown shows by itself. `room`: how many fit. */
export function autoUnits(ms: number, allDay: boolean, room: number): Unit[] {
  if (allDay) return ["d"];
  return (ms >= 864e5 ? (["d", "h", "m", "s"] as const) : (["h", "m", "s"] as const)).slice(0, Math.max(2, room));
}
/**
 * The time left, split over the picked units, biggest first. Months and days are real calendar ones in Central time.
 * When nothing smaller than a day is picked it counts days on the calendar, so the day before always reads 1.
 * Empty means it's today.
 */
export function partsTo(at: number, now: number, units: Unit[], pad = false): Part[] {
  const u = ORDER.filter((x) => units.includes(x)), zone = "America/Chicago", whole = !u.some((x) => x === "h" || x === "m" || x === "s");
  let a = DateTime.fromMillis(now, { zone }), b = DateTime.fromMillis(Math.max(at, now), { zone });
  if (whole) { a = a.startOf("day"); b = b.startOf("day"); if (+a >= +b) return []; }
  const d = b.diff(a, u.map((x) => LUXON[x])).toObject(), last = u.at(-1)!;
  // 1.9 weeks, not 1, when weeks are all it shows.
  const n = u.map((x) => { const v = d[LUXON[x]] ?? 0; return x === last && whole && x !== "d" ? Math.floor(v * 10 + 1e-6) / 10 : Math.floor(v + 1e-6); });
  const from = Math.min(n.findIndex((v) => v > 0) < 0 ? u.length - 1 : n.findIndex((v) => v > 0), u.length - 1);
  return u.slice(from).map((x, i) => part(x, n[from + i]!, pad && i > 0 && (x === "h" || x === "m" || x === "s")));
}
/** A timer's seconds. Hours show once there are any. */
export function partsOf(secs: number, pad: boolean): Part[] {
  const s = Math.max(0, Math.round(secs)), h = Math.floor(s / 3600);
  return [...(h ? [part("h", h, false)] : []), part("m", Math.floor(s / 60) % 60, pad && h > 0), part("s", s % 60, pad)];
}
/** 13d 15:36:45, or 13d 15h 36m. */
export function oneLine(p: Part[], clock: boolean): string {
  if (!clock) return p.map((x) => `${x.n}${SHORT[x.u]}`).join(" ");
  const big = p.filter((x) => x.u === "mo" || x.u === "w" || x.u === "d"), small = p.filter((x) => !big.includes(x));
  return [...big.map((x) => `${x.n}${SHORT[x.u]}`), small.length > 1 ? small.map((x) => x.n).join(":") : small.map((x) => `${x.n}${SHORT[x.u]}`).join("")].filter(Boolean).join(" ");
}
export const aloud = (p: Part[]) => p.map((x) => `${x.n} ${x.word.toLowerCase()}`).join(", ");
