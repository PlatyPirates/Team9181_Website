// Read a Google Calendar event back into our own fields. Pure functions, no I/O.
//
// To know what a member changed in Google, we keep a short fingerprint of each
// field as Google returned it right after our last push. A field whose
// fingerprint no longer matches was changed in Google; everything else, our own
// pushes included, is left alone.
import { createHash } from "node:crypto";
import { DateTime } from "luxon";
import { googleRRule } from "./google-payload";
import { wallToUtc } from "./time";
import { CAL_TZ } from "./types";

interface GoogleTime {
  dateTime?: string | null;
  date?: string | null;
}

/** The parts of a Google event we read. */
export interface GoogleItem {
  id: string;
  status?: string;
  etag?: string;
  updated?: string;
  eventType?: string;
  summary?: string;
  description?: string;
  location?: string;
  start?: GoogleTime;
  end?: GoogleTime;
  recurrence?: string[] | null;
  /** Set on one date of a series that was changed or removed. */
  recurringEventId?: string;
  originalStartTime?: GoogleTime;
  extendedProperties?: { private?: Record<string, string> };
}

/** e = etag; f = the lines we added under the text; n = notes were included; the rest are fingerprints. */
export interface Fingerprint {
  e?: string;
  s: string;
  d: string;
  l: string;
  w: string;
  r: string;
  x: string;
  f?: string[];
  n?: boolean;
}
export type Field = "s" | "d" | "l" | "w" | "r" | "x";
const FIELDS: Field[] = ["s", "d", "l", "w", "r", "x"];

const TAGS = "a|b|i|u|s|br|p|div|span|ul|ol|li|strong|em|font|html-blob|h[1-6]";

/** Google's editor saves descriptions as HTML. Back to plain text. */
export function plainText(raw: string | null | undefined): string {
  let t = (raw ?? "").replace(/\r\n?/g, "\n");
  t = t.replace(/<a\b[^>]*?href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, label: string) => {
    const text = label.replace(/<[^>]+>/g, "").trim();
    const url = href.replace(/&amp;/g, "&");
    const same = text.replace(/&amp;/g, "&").replace(/\/$/, "") === url.replace(/\/$/, "");
    return same || !text || /^https?:\/\/(www\.)?google\.com\/url/.test(url) ? text || url : `${text} (${url})`;
  });
  t = t
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "- ")
    .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
    .replace(new RegExp(`</?(?:${TAGS})\\b[^>]*>`, "gi"), "")
    .replace(/&nbsp;|\u00a0/g, " ")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  return t.split("\n").map((l) => l.trimEnd()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

const rruleOf = (item: Pick<GoogleItem, "recurrence">) =>
  (item.recurrence ?? []).find((l) => l.startsWith("RRULE:"))?.slice(6) ?? null;

/** Same rule, same text: Google may reorder the parts or add WKST. */
function canonicalRule(rule: string | null): string {
  if (!rule) return "";
  return rule.split(";")
    .filter((p) => p && !p.startsWith("WKST=") && p !== "INTERVAL=1")
    .map((p) => (p.startsWith("BYDAY=") ? `BYDAY=${p.slice(6).split(",").sort().join(",")}` : p))
    .sort().join(";");
}

/** Google's rule → ours: UNTIL in Central wall time, and yearly as every 12 months (the form has no yearly). */
export function ruleFromGoogle(rule: string): string {
  let parts = rule.split(";").filter(Boolean);
  const get = (k: string) => parts.find((p) => p.startsWith(`${k}=`))?.slice(k.length + 1);
  const interval = Number(get("INTERVAL") ?? 1) || 1;
  if (get("FREQ") === "YEARLY" && interval <= 8 && !get("BYYEARDAY") && !get("BYWEEKNO") && !(get("BYMONTH") ?? "").includes(",")) {
    parts = ["FREQ=MONTHLY", `INTERVAL=${interval * 12}`, ...parts.filter((p) => !/^(FREQ|INTERVAL|BYMONTH)=/.test(p))];
  }
  // The week's first day only matters when weeks are skipped.
  if (interval === 1) parts = parts.filter((p) => !p.startsWith("WKST="));
  return parts.map((p) => {
    if (!p.startsWith("UNTIL=")) return p;
    const v = p.slice(6);
    if (!v.endsWith("Z")) return v.length === 8 ? `UNTIL=${v}T235959` : p;
    const at = DateTime.fromFormat(v, "yyyyMMdd'T'HHmmss'Z'", { zone: "utc" });
    return at.isValid ? `UNTIL=${at.setZone(CAL_TZ).toFormat("yyyyMMdd'T'HHmmss")}` : p;
  }).join(";");
}

/** The item's rule in our form, or `current` when it still means the same. */
export function readRule(item: GoogleItem, current: string | null, allDay: boolean): string | null {
  const rule = rruleOf(item);
  if (!rule) return null;
  if (current && canonicalRule(googleRRule(current, allDay).slice(6)) === canonicalRule(rule)) return current;
  return ruleFromGoogle(rule);
}

/** Central dates (yyyy-MM-dd) taken out of the series with EXDATE. */
export function exdatesOf(item: Pick<GoogleItem, "recurrence">): string[] {
  const out = new Set<string>();
  for (const line of item.recurrence ?? []) {
    if (!line.startsWith("EXDATE")) continue;
    for (const v of line.slice(line.lastIndexOf(":") + 1).split(",")) {
      const day = `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`;
      if (!v.endsWith("Z")) out.add(day);
      else {
        const at = DateTime.fromFormat(v, "yyyyMMdd'T'HHmmss'Z'", { zone: "utc" });
        if (at.isValid) out.add(at.setZone(CAL_TZ).toFormat("yyyy-MM-dd"));
      }
    }
  }
  return [...out].sort();
}

/** A Google start or end → UTC ISO. */
export function instant(t: GoogleTime | undefined): string | null {
  if (t?.date) return new Date(wallToUtc(t.date, "00:00")).toISOString();
  const ms = t?.dateTime ? Date.parse(t.dateTime) : NaN;
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

export function readTimes(item: GoogleItem): { starts_at: string; ends_at: string; all_day: boolean } | null {
  const starts_at = instant(item.start);
  const ends_at = instant(item.end) ?? starts_at;
  if (!starts_at || !ends_at || ends_at < starts_at) return null;
  return { starts_at, ends_at, all_day: Boolean(item.start?.date) };
}

const short = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 10);

export function fingerprint(item: Omit<GoogleItem, "status">, extra: Pick<Fingerprint, "f" | "n"> = {}): Fingerprint {
  const when = readTimes(item as GoogleItem);
  return {
    ...(item.etag ? { e: item.etag } : {}),
    s: short((item.summary ?? "").trim()),
    d: short(plainText(item.description).replace(/\s+/g, " ")),
    l: short((item.location ?? "").trim()),
    w: short(when ? `${when.all_day}|${when.starts_at}|${when.ends_at}` : ""),
    r: short(canonicalRule(rruleOf(item))),
    x: short(exdatesOf(item).join(",")),
    ...extra,
  };
}

export const changedFields = (was: Fingerprint, now: Fingerprint): Field[] => FIELDS.filter((k) => was[k] !== now[k]);

/**
 * Take the member's own text back out of a description we built (text, notes,
 * then our footer). Null when the notes can't be told apart from the text any
 * more: notes are for members only, so they must never end up in the text.
 */
export function readDescription(
  item: GoogleItem, known: Pick<Fingerprint, "f" | "n">, before: string | null,
): { description: string; notes?: string } | null {
  const lines = plainText(item.description).split("\n");
  for (const f of known.f ?? []) {
    const at = f.startsWith("View in the team portal:")
      ? lines.findLastIndex((l) => l.trim().startsWith("View in the team portal:"))
      : lines.findLastIndex((l) => l.trim() === f.trim());
    if (at >= 0) lines.splice(at, 1);
  }
  const text = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!known.n) return { description: text.slice(0, 5000) };
  const old = plainText(before);
  const from = old && text.startsWith(old) ? old.length : 0;
  const m = /(^|\n)[ \t]*Notes:/.exec(text.slice(from));
  if (!m) return null;
  const at = from + m.index;
  return { description: text.slice(0, at).trim().slice(0, 5000), notes: text.slice(at + m[0].length).trim().slice(0, 5000) };
}
