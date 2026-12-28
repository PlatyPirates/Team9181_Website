// Leaderboards beyond the season (att_boards, 0105): one stretch of dates, or one that repeats.
// Safe for client and server. All dates are Chicago dates, YYYY-MM-DD.
import { addDays } from "@/lib/attendance";

export interface Board {
  id: string; name: string; starts_on: string; ends_on: string | null;
  /** Both null = doesn't repeat. */
  every: number | null; unit: "day" | "week" | "month" | null;
  on_home: boolean;
}
type Schedule = Pick<Board, "starts_on" | "ends_on" | "every" | "unit">;

/** The Week and Month choices everyone always has (weeks start on Monday). */
export const EVERY_WEEK: Schedule = { starts_on: "2024-01-01", ends_on: null, every: 1, unit: "week" };
export const EVERY_MONTH: Schedule = { starts_on: "2024-01-01", ends_on: null, every: 1, unit: "month" };

/** Monday of the week containing ymd. */
export function weekStart(ymd: string): string {
  return addDays(ymd, -((new Date(`${ymd}T12:00:00Z`).getUTCDay() + 6) % 7));
}

/** Same day n months later, or that month's last day (Jan 31 → Feb 28 → Mar 31, counted from the first start). */
function addMonths(ymd: string, n: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}

function startOf(s: Schedule, i: number): string {
  if (!s.every || !s.unit) return s.starts_on;
  return s.unit === "month" ? addMonths(s.starts_on, i * s.every) : addDays(s.starts_on, i * s.every * (s.unit === "week" ? 7 : 1));
}

const dayNumber = (ymd: string) => Date.parse(`${ymd}T12:00:00Z`) / 86400000;

/** Which round a day falls in, counting from 0 (never before the first). */
function roundOn(s: Schedule, ymd: string): number {
  if (!s.every || !s.unit || ymd <= s.starts_on) return 0;
  if (s.unit !== "month") return Math.floor((dayNumber(ymd) - dayNumber(s.starts_on)) / (s.every * (s.unit === "week" ? 7 : 1)));
  const [y, m] = ymd.split("-").map(Number);
  const [y0, m0] = s.starts_on.split("-").map(Number);
  const i = Math.floor(((y - y0) * 12 + m - m0) / s.every);
  return startOf(s, i) > ymd ? i - 1 : i;
}

export interface Round { index: number; from: string; to: string; /** The newest round people can look at. */ latest: number }

/** Round `index` of a leaderboard, or the one running today (the last one once it's over). */
export function roundOf(s: Schedule, today: string, index?: number | null): Round {
  const latest = roundOn(s, s.ends_on && s.ends_on < today ? s.ends_on : today);
  const i = index == null || !Number.isInteger(index) ? latest : Math.min(latest, Math.max(0, index));
  const from = startOf(s, i);
  const end = s.every ? addDays(startOf(s, i + 1), -1) : s.ends_on!;
  return { index: i, from, to: s.ends_on && s.ends_on < end ? s.ends_on : end, latest };
}

/** "every week", "every 10 days", or null when it doesn't repeat. */
export function repeatLabel(s: Schedule): string | null {
  if (!s.every || !s.unit) return null;
  return s.every === 1 ? `every ${s.unit}` : `every ${s.every} ${s.unit}s`;
}

/** "Dec 21 to Dec 27", with years when they aren't this year's. */
export function datesLabel(from: string, to: string | null, today: string): string {
  const day = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC", month: "short", day: "numeric", ...(ymd.slice(0, 4) !== today.slice(0, 4) ? { year: "numeric" } : {}),
  });
  if (!to) return `${from > today ? "from" : "since"} ${day(from)}`;
  return from === to ? day(from) : `${day(from)} to ${day(to)}`;
}
