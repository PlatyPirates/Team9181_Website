import "server-only";
import { revalidatePath } from "next/cache";
import type { createAdminClient } from "@/utils/supabase/admin";
import { calendarToTeamEvent, rekeyTeamEvent } from "@/lib/events-link";
import { syncMeetings } from "@/lib/attendance-server";
import { DateTime } from "luxon";
import { gcal, GoogleError } from "./google";
import { googleIdFor } from "./google-payload";
import {
  changedFields, exdatesOf, fingerprint, instant, plainText, readDescription, readRule, readTimes,
  type Fingerprint, type GoogleItem,
} from "./google-read";
import { expandEvent, seriesEnd } from "./recurrence";
import { EVENT_COLS, exceptionsFor } from "./server";
import { CAL_TZ, type CalendarEventRow, type ExceptionRow } from "./types";

// Google → portal, for members who turned two-way sync on. Google hands us
// only what changed since the last look (sync token). Each change is saved
// through the cal_google_* functions (0106), which act as the member, so
// nobody can do more from Google than they could in the portal. Whatever isn't
// saved is put back by the push that follows.

type Admin = ReturnType<typeof createAdminClient>;

export interface MapRow {
  event_id: string;
  google_event_id: string;
  extra_ids: string[];
  content_hash: string;
  pushed?: Record<string, Fingerprint>;
}

export interface PullResult {
  /** The calendar is gone from their Google account. */
  gone: boolean;
  /** Everything in the calendar by id, when Google sent all of it (first look, or an expired token). */
  full: Map<string, GoogleItem> | null;
  /** Something was saved or has to be put back, so a push must follow. */
  changed: boolean;
}

const FIELDS =
  "nextPageToken,nextSyncToken,items(id,status,etag,updated,eventType,summary,description,location,start,end,recurrence,recurringEventId,originalStartTime,extendedProperties)";

interface Page {
  items?: GoogleItem[];
  nextPageToken?: string;
  nextSyncToken?: string;
}

/** What changed since `syncToken` (or everything, without one). Null: the calendar is gone. */
async function listChanges(token: string, calId: string, syncToken: string | null) {
  const items: GoogleItem[] = [];
  let page: string | undefined;
  let since = syncToken;
  for (;;) {
    const q = new URLSearchParams({ maxResults: "250", fields: FIELDS });
    if (since) q.set("syncToken", since);
    if (page) q.set("pageToken", page);
    const { status, data } = await gcal<Page>(token, "GET", `/calendars/${encodeURIComponent(calId)}/events?${q}`);
    if (status === 404) return null;
    if (status === 410 && since) {
      // Google forgot the token: start over with the whole calendar.
      since = null;
      page = undefined;
      items.length = 0;
      continue;
    }
    if (status !== 200 || !data) throw new GoogleError(`Couldn't read the Google calendar (${status}).`, status);
    items.push(...(data.items ?? []));
    if (data.nextPageToken) {
      page = data.nextPageToken;
      continue;
    }
    return { items, next: data.nextSyncToken ?? null, full: !since };
  }
}

const dayOf = (iso: string) => DateTime.fromISO(new Date(iso).toISOString(), { zone: "utc" }).setZone(CAL_TZ).toFormat("yyyy-MM-dd");

/** The series' regular start on that Central date, or null when it has none. */
function startOn(row: CalendarEventRow, day: string): string | null {
  const from = DateTime.fromISO(day, { zone: CAL_TZ });
  if (!row.rrule || !from.isValid) return null;
  return expandEvent(row, [], from.toUTC().toISO()!, from.plus({ days: 1 }).toUTC().toISO()!)
    .find((o) => dayOf(o.occurrence) === day)?.occurrence ?? null;
}

export async function pullFromGoogle(
  admin: Admin, token: string, link: { user_id: string; sync_token?: string | null }, calId: string,
): Promise<PullResult> {
  const uid = link.user_id;
  const list = await listChanges(token, calId, link.sync_token ?? null);
  if (!list) return { gone: true, full: null, changed: false };
  const full = list.full ? new Map(list.items.map((i) => [i.id, i])) : null;
  if (!list.items.length) {
    if (list.next !== link.sync_token) await saveToken(admin, uid, list.next);
    return { gone: false, full, changed: false };
  }

  const { data: mapData, error: mapErr } = await admin.from("google_event_map").select("*").eq("user_id", uid);
  if (mapErr) throw new Error(mapErr.message);
  const maps = (mapData ?? []) as MapRow[];
  const byMain = new Map(maps.map((m) => [m.google_event_id, m]));
  const byExtra = new Map(maps.flatMap((m) => (m.extra_ids ?? []).map((x) => [x, m] as const)));
  /** Added this run, so every date in it is news. */
  const fresh = new Set<string>();
  const putBack = new Set<string>();
  let saved = false;

  const rpc = async <T>(name: string, args: Record<string, unknown>): Promise<T | "denied"> => {
    const { data, error } = await admin.rpc(name, { p_uid: uid, ...args });
    // The calendar's own rules said no (or the values make no sense): the portal's version stays.
    if (error) {
      console.error(`[calendar] ${name}`, uid, error.message);
      return "denied";
    }
    return data as T;
  };
  const load = async (id: string): Promise<{ row: CalendarEventRow; ex: ExceptionRow[]; hidden: Set<string> } | null> => {
    const [{ data }, { data: hid }] = await Promise.all([
      admin.from("calendar_events").select(EVENT_COLS).eq("id", id).maybeSingle(),
      admin.from("calendar_hidden_events").select("on_date").eq("user_id", uid).eq("event_id", id),
    ]);
    if (!data) return null;
    const row = data as CalendarEventRow;
    return { row, ex: (await exceptionsFor(admin, [row])).get(id) ?? [], hidden: new Set((hid ?? []).map((h) => h.on_date as string)) };
  };
  const at = (item: GoogleItem) => item.updated ?? new Date().toISOString();
  const drop = (googleId: string) =>
    gcal(token, "DELETE", `/calendars/${encodeURIComponent(calId)}/events/${encodeURIComponent(googleId)}`);
  const remove = async (id: string, start: string | null, item: GoogleItem) => {
    const r = await rpc<string>("cal_google_remove", { p_event: id, p_start: start, p_at: at(item) });
    if (r === "deleted" || r === "hidden") saved = true;
    else if (r !== "gone") putBack.add(id);
  };
  /** Dates taken out of a series with EXDATE (some calendar apps do it that way). */
  const removeDates = async (id: string, item: GoogleItem) => {
    const cur = await load(id);
    if (!cur) return;
    const known = new Set([...cur.ex.map((x) => dayOf(x.original_start)), ...cur.hidden]);
    for (const day of exdatesOf(item)) {
      const start = known.has(day) ? null : startOn(cur.row, day);
      if (start) await remove(id, start, item);
    }
  };
  /** Title, text, place, time and repeat of an event that's new to the portal. */
  const readAll = (item: GoogleItem, known: Pick<Fingerprint, "f" | "n">) => {
    const when = readTimes(item);
    if (!when) return null;
    const text = readDescription(item, known, null) ?? { description: "" };
    const rrule = readRule(item, null, when.all_day);
    return {
      title: (item.summary ?? "").trim().slice(0, 200) || "Untitled event",
      ...text,
      location: (item.location ?? "").trim().slice(0, 300),
      ...when,
      rrule,
      rrule_until: seriesEnd(rrule, when.starts_at, when.ends_at),
    };
  };

  // --- 1. "This and following": Google cut a series and made a new one from it ---
  const denied = new Set<string>();
  const dropped = new Set<string>();
  for (const item of list.items) {
    if (item.status === "cancelled" || item.recurringEventId || byMain.has(item.id) || !/_R\d{8}/.test(item.id)) continue;
    const parent = byMain.get(item.id.replace(/_R\d{8}.*$/, "")) ?? maps.find((m) => m.event_id === item.extendedProperties?.private?.platyEventId);
    const known = parent?.pushed?.[parent.google_event_id];
    const cur = parent && known && (await load(parent.event_id));
    if (!parent || !cur) continue;
    const set = readAll(item, known);
    // The day it starts, so a changed date on that same day moves over too.
    const since = set && DateTime.fromISO(dayOf(set.starts_at), { zone: CAL_TZ }).toUTC().toISO();
    const id = set && (await rpc<string | null>("cal_google_split", { p_parent: parent.event_id, p_google_id: item.id, p_since: since, p_set: set }));
    if (id && id !== "denied") {
      byMain.set(item.id, { event_id: id, google_event_id: item.id, extra_ids: [], content_hash: "" });
      fresh.add(id);
      saved = true;
      await removeDates(id, item);
    } else {
      await drop(item.id);
      dropped.add(item.id);
      denied.add(parent.event_id);
      putBack.add(parent.event_id);
    }
  }

  // --- 2. Whole events, dates that already had their own copy, and new events ---
  for (const item of list.items) {
    if (item.recurringEventId || dropped.has(item.id)) continue;
    const main = byMain.get(item.id);
    const map = main ?? byExtra.get(item.id);

    if (!map) {
      if (item.status === "cancelled" || (item.eventType && item.eventType !== "default")) continue;
      // Ours, but not in the map yet: the push that made it was cut off, and will finish.
      const ours = item.extendedProperties?.private?.platyEventId;
      if (ours && (item.id === googleIdFor(ours) || item.id.startsWith(`${googleIdFor(ours)}0`))) continue;
      const set = readAll(item, { f: ["View in the team portal:"] });
      const id = set && (await rpc<string | null>("cal_google_import", { p_google_id: item.id, p_set: set }));
      if (!id || id === "denied") continue; // left alone in Google
      byMain.set(item.id, { event_id: id, google_event_id: item.id, extra_ids: [], content_hash: "" });
      fresh.add(id);
      saved = true;
      await removeDates(id, item);
      continue;
    }

    if (fresh.has(map.event_id) || denied.has(map.event_id)) continue;
    const known = map.pushed?.[item.id];
    if (!known || (item.etag && item.etag === known.e)) continue; // not ours to compare yet, or our own push coming back
    const cur = await load(map.event_id);
    if (!cur) continue; // deleted in the portal: the push takes it out of Google
    const { row } = cur;

    if (main) {
      if (item.status === "cancelled") {
        await remove(row.id, null, item);
        continue;
      }
      const diff = changedFields(known, fingerprint(item));
      if (!diff.length) continue; // a reminder or color: theirs to keep
      putBack.add(row.id);
      const set: Record<string, unknown> = {};
      const title = (item.summary ?? "").trim().slice(0, 200);
      if (diff.includes("s") && title && title !== row.title) set.title = title;
      const place = (item.location ?? "").trim().slice(0, 300);
      if (diff.includes("l") && place !== (row.location ?? "")) set.location = place;
      if (diff.includes("d")) Object.assign(set, textChange(item, known, row.description, row.notes));
      const when = (diff.includes("w") && readTimes(item)) || {
        starts_at: new Date(row.starts_at).toISOString(), ends_at: new Date(row.ends_at).toISOString(), all_day: row.all_day,
      };
      const moved = Date.parse(when.starts_at) !== Date.parse(row.starts_at) || Date.parse(when.ends_at) !== Date.parse(row.ends_at) || when.all_day !== row.all_day;
      if (moved) Object.assign(set, when);
      const rrule = diff.includes("r") ? readRule(item, row.rrule, when.all_day) : row.rrule;
      if (rrule !== row.rrule) set.rrule = rrule;
      if (moved || rrule !== row.rrule) set.rrule_until = seriesEnd(rrule, when.starts_at, when.ends_at);
      if (Object.keys(set).length) {
        const r = await rpc<string>("cal_google_edit_event", { p_event: row.id, p_set: set, p_at: at(item) });
        if (r === "applied") {
          saved = true;
          await quietly(async () => {
            await rekeyTeamEvent(admin, row.id, row, { rrule, starts_at: when.starts_at });
            if (rrule && row.rrule) return;
            await calendarToTeamEvent(admin, row.id, rrule ? when.starts_at : "", {
              title: (set.title as string) ?? row.title,
              location: ((set.location as string | undefined) ?? row.location) || null,
              ...when,
            }, uid);
          });
        }
      }
      if (diff.includes("x")) await removeDates(row.id, item);
      continue;
    }

    // One date with its own copy. Its regular start is the end of its id (see google-payload.ts).
    const stamp = DateTime.fromFormat(item.id.slice(-14), "yyyyMMddHHmmss", { zone: "utc" });
    if (!stamp.isValid) continue;
    const start = stamp.toJSDate().toISOString();
    if (item.status === "cancelled") {
      await remove(row.id, start, item);
      continue;
    }
    const diff = changedFields(known, fingerprint(item));
    if (!diff.length) continue;
    putBack.add(row.id);
    const x = cur.ex.find((e) => Date.parse(e.original_start) === Date.parse(start));
    if (x) await editDate(row, x, start, item, known, diff);
  }

  // --- 3. Single dates of a series, changed or removed for the first time ---
  for (const item of list.items) {
    if (!item.recurringEventId) continue;
    const map = byMain.get(item.recurringEventId);
    const day = instant(item.originalStartTime);
    if (!map || !day || denied.has(map.event_id)) continue;
    const cur = await load(map.event_id);
    const start = cur && startOn(cur.row, dayOf(day));
    if (!cur || !start) continue;
    const { row } = cur;
    const x = cur.ex.find((e) => Date.parse(e.original_start) === Date.parse(start));
    const known = map.pushed?.[map.google_event_id] ?? (fresh.has(map.event_id) ? { f: [], n: false } : null);

    if (item.status === "cancelled") {
      // With its own copy, or taken out already, this is only the empty slot it left.
      if (x || cur.hidden.has(dayOf(start))) continue;
      if (known) await remove(row.id, start, item);
      else await restoreDate(row, start, item);
      continue;
    }
    if (known && !cur.hidden.has(dayOf(start))) {
      const diff = changedFields(fingerprint(dateItem(row, start, item)), fingerprint(item)).filter((k) => k !== "d");
      if ("d" in known ? fingerprint(item).d !== known.d : plainText(item.description) !== plainText(row.description)) (diff as string[]).push("d");
      if (!diff.length && !x) continue;
      if (await editDate(row, x, start, item, known, diff)) {
        await drop(item.id); // the push gives this date its own copy
        continue;
      }
    }
    if (x || cur.hidden.has(dayOf(start))) await drop(item.id);
    else await restoreDate(row, start, item);
  }

  /** Save one date's change. True when it's in the portal now. */
  async function editDate(
    row: CalendarEventRow, x: ExceptionRow | undefined, start: string, item: GoogleItem, known: Pick<Fingerprint, "f" | "n">, diff: string[],
  ): Promise<boolean> {
    const set: Record<string, unknown> = {};
    const title = (item.summary ?? "").trim().slice(0, 200);
    if (diff.includes("s") && title) set.title = title;
    if (diff.includes("l")) set.location = (item.location ?? "").trim().slice(0, 300);
    if (diff.includes("d")) Object.assign(set, textChange(item, known, x?.description ?? row.description, x?.notes ?? row.notes));
    const when = diff.includes("w") ? readTimes(item) : null;
    // A single date can't switch between timed and all-day here.
    if (when && when.all_day === row.all_day) Object.assign(set, { starts_at: when.starts_at, ends_at: when.ends_at });
    if (!Object.keys(set).length) return false;
    const r = await rpc<string>("cal_google_edit_date", { p_event: row.id, p_start: start, p_set: set, p_at: at(item) });
    if (r !== "applied") return false;
    saved = true;
    await quietly(async () => {
      const { data: now } = await admin.from("calendar_event_exceptions").select("title, location, starts_at, ends_at")
        .eq("event_id", row.id).eq("original_start", start).maybeSingle();
      if (now) {
        await calendarToTeamEvent(admin, row.id, start, {
          title: now.title as string, location: ((now.location as string | null) ?? row.location) || null,
          starts_at: now.starts_at as string, ends_at: now.ends_at as string, all_day: row.all_day,
        }, uid);
      }
    });
    return true;
  }

  /** Put one date of the series back the way the portal has it. */
  async function restoreDate(row: CalendarEventRow, start: string, item: GoogleItem) {
    const master = full?.get(item.recurringEventId!) ??
      (await gcal<GoogleItem>(token, "GET", `/calendars/${encodeURIComponent(calId)}/events/${encodeURIComponent(item.recurringEventId!)}`)).data;
    const want = dateItem(row, start, item);
    await gcal(token, "PATCH", `/calendars/${encodeURIComponent(calId)}/events/${encodeURIComponent(item.id)}`, {
      status: "confirmed", summary: row.title, location: row.location ?? "", description: master?.description ?? "",
      start: want.start, end: want.end,
    });
  }

  for (const id of putBack) await admin.from("google_event_map").update({ content_hash: "" }).eq("user_id", uid).eq("event_id", id);
  // Last, so a run that's cut off looks at the same changes again.
  await saveToken(admin, uid, list.next);
  if (saved) {
    await quietly(async () => {
      revalidatePath("/portal/calendar");
      await syncMeetings();
    });
  }
  return { gone: false, full, changed: saved || putBack.size > 0 };
}

/** One regular date of a series, the way Google would describe it. */
function dateItem(row: CalendarEventRow, start: string, like: GoogleItem): GoogleItem {
  const end = new Date(Date.parse(start) + Date.parse(row.ends_at) - Date.parse(row.starts_at)).toISOString();
  const time = (iso: string) => (row.all_day ? { date: dayOf(iso), dateTime: null } : { dateTime: iso, date: null, timeZone: CAL_TZ });
  return { id: like.id, summary: row.title, location: row.location ?? "", description: like.description, start: time(start), end: time(end) };
}

function textChange(item: GoogleItem, known: Pick<Fingerprint, "f" | "n">, description: string | null, notes: string | null) {
  const set: { description?: string; notes?: string } = {};
  const t = readDescription(item, known, description);
  if (!t) return set;
  if (t.description !== plainText(description)) set.description = t.description;
  if (t.notes !== undefined && t.notes !== plainText(notes)) set.notes = t.notes;
  return set;
}

async function saveToken(admin: Admin, uid: string, next: string | null) {
  await admin.from("google_calendar_links").update({ sync_token: next }).eq("user_id", uid);
}

/** Follow-up work: the change itself is already saved. */
async function quietly(fn: () => Promise<void>) {
  try {
    await fn();
  } catch (e) {
    console.error("[calendar] after a Google change", e);
  }
}
