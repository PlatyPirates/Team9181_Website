import "server-only";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import type { createAdminClient } from "@/utils/supabase/admin";
import { crewOf, notifyEvt } from "@/lib/events-notify";
import { whenLabel, type EvtEvent } from "@/lib/events";
import { EVENT_COLS, expandRows } from "@/lib/calendar/server";
import type { CalendarEventRow, Occurrence } from "@/lib/calendar/types";
import type { createClient } from "@/utils/supabase/server";

// The link between a Calendar event and its team event (evt_events.calendar_event_id + occurrence).
// Everything here uses the service role: check the person's permission before calling.
type Admin = ReturnType<typeof createAdminClient>;

const isoKey = (t: string) => new Date(t).toISOString();

/** Shift, private row and organizers every new team event starts with. */
export async function setupNewEvent(admin: Admin, id: string, ev: Pick<EvtEvent, "starts_at" | "ends_at">, organizers: string[], by: string) {
  await admin.from("evt_private").upsert({ event_id: id }, { onConflict: "event_id", ignoreDuplicates: true });
  const { count } = await admin.from("evt_shifts").select("id", { count: "exact", head: true }).eq("event_id", id);
  if (!count) await admin.from("evt_shifts").insert({ event_id: id, label: "Whole event", starts_at: ev.starts_at, ends_at: ev.ends_at, is_default: true });
  const rows = Array.from(new Set(organizers)).map((member_id) => ({ event_id: id, member_id, added_by: by }));
  if (rows.length) await admin.from("evt_organizers").upsert(rows, { onConflict: "event_id,member_id", ignoreDuplicates: true });
}

/** The live team event of a Calendar event ('' = one-off, else the date's original start). */
export async function linkedTeamEvent(admin: Admin, calId: string, occurrence: string) {
  const { data } = await admin.from("evt_events").select("id, status, title, location, starts_at, ends_at, all_day")
    .eq("calendar_event_id", calId).eq("occurrence", occurrence).not("status", "in", "(declined,cancelled)").maybeSingle();
  return data as Pick<EvtEvent, "id" | "status" | "title" | "location" | "starts_at" | "ends_at" | "all_day"> | null;
}

/** Make a Draft team event out of a Calendar event (or return the one it already has). */
export async function teamEventFromCalendar(admin: Admin, calId: string, occ: string, type: string, by: string): Promise<{ id: string } | { error: string }> {
  const { data: cal } = await admin.from("calendar_events")
    .select("id, title, location, starts_at, ends_at, all_day, description, rrule, is_private").eq("id", calId).maybeSingle();
  if (!cal) return { error: "That Calendar event no longer exists." };
  if (cal.is_private) return { error: "A personal event can't be a team event. Change it to Team first." };
  const { data: t } = await admin.from("evt_types").select("key, archived, reflection_required").eq("key", type).maybeSingle();
  if (!t || t.archived) return { error: "Pick an event type." };
  if (cal.rrule && Number.isNaN(Date.parse(occ))) return { error: "Pick one date of the repeating event." };
  const occurrence = cal.rrule ? isoKey(occ) : "";
  let starts = cal.starts_at as string;
  let ends = cal.ends_at as string;
  let title = cal.title as string;
  let location = cal.location as string | null;
  let summary = cal.description as string | null;
  if (occurrence) {
    const dur = Date.parse(ends) - Date.parse(starts);
    const { data: ex } = await admin.from("calendar_event_exceptions").select("*").eq("event_id", calId).eq("original_start", occurrence).maybeSingle();
    starts = (ex?.starts_at as string) ?? occurrence;
    ends = (ex?.ends_at as string) ?? new Date(Date.parse(occurrence) + dur).toISOString();
    title = (ex?.title as string) ?? title;
    location = (ex?.location as string | null) ?? location;
    summary = (ex?.description as string | null) ?? summary;
  }
  const existing = await linkedTeamEvent(admin, calId, occurrence);
  if (existing) return { id: existing.id };
  const { data, error } = await admin.from("evt_events").insert({
    calendar_event_id: calId, occurrence, type_key: type, status: "draft", title, location: location || null, starts_at: starts, ends_at: ends,
    all_day: !!cal.all_day, summary: summary || null, reflection_required: !!t.reflection_required, created_by: by,
  }).select("id").single();
  if (error || !data) return { error: error?.message ?? "Couldn't make the team event." };
  await setupNewEvent(admin, data.id as string, { starts_at: starts, ends_at: ends }, [by], by);
  revalidatePath("/portal/events", "layout");
  return { id: data.id as string };
}

/** Link an existing team event to this Calendar date. Returns the Calendar entry it had before, if any. */
export async function repointTeamEvent(admin: Admin, id: string, calId: string, occurrence: string): Promise<{ status: string; old: { id: string; occurrence: string } | null } | { error: string }> {
  const { data: ev } = await admin.from("evt_events").select("status, calendar_event_id, occurrence").eq("id", id).maybeSingle();
  if (!ev || !["draft", "open", "closed"].includes(ev.status as string)) return { error: "that team event is finished, cancelled or gone." };
  const { error } = await admin.from("evt_events").update({ calendar_event_id: calId, occurrence, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/portal/events", "layout");
  return { status: ev.status as string, old: ev.calendar_event_id ? { id: ev.calendar_event_id as string, occurrence: (ev.occurrence as string) ?? "" } : null };
}

/** Take the Draft back out of Team Events. Only while nothing has been added to it. */
export async function dropDraftTeamEvent(admin: Admin, id: string): Promise<string | null> {
  const counts = await Promise.all((["evt_signups", "evt_lists", "evt_docs", "evt_media"] as const).map((t) =>
    admin.from(t).select("id", { count: "exact", head: true }).eq("event_id", id)));
  if (counts.some((c) => c.error || (c.count ?? 0) > 0)) {
    return "its team event already has sign-ups, lists, docs or photos. Cancel it in Team Events instead.";
  }
  const { error, count } = await admin.from("evt_events").delete({ count: "exact" }).eq("id", id).eq("status", "draft");
  if (error) return error.message;
  if (!count) return "its team event is already published. Cancel it in Team Events instead.";
  revalidatePath("/portal/events", "layout");
  return null;
}

/** A Calendar edit moves the linked team event's title, time and place with it. (Team Events edits already update the Calendar.) */
export async function calendarToTeamEvent(
  admin: Admin, calId: string, occurrence: string,
  now: Pick<EvtEvent, "title" | "location" | "starts_at" | "ends_at" | "all_day">, by: string,
) {
  const ev = await linkedTeamEvent(admin, calId, occurrence);
  if (!ev || !["draft", "open", "closed"].includes(ev.status)) return;
  const time = Date.parse(ev.starts_at) !== Date.parse(now.starts_at) || Date.parse(ev.ends_at) !== Date.parse(now.ends_at) || ev.all_day !== now.all_day;
  const place = (ev.location ?? "") !== (now.location ?? "");
  if (!time && !place && ev.title === now.title) return;
  const { error } = await admin.from("evt_events").update({
    title: now.title, location: now.location || null, starts_at: now.starts_at, ends_at: now.ends_at, all_day: now.all_day, updated_at: new Date().toISOString(),
  }).eq("id", ev.id);
  if (error) throw new Error(error.message);
  if (time) await admin.from("evt_shifts").update({ starts_at: now.starts_at, ends_at: now.ends_at }).eq("event_id", ev.id).eq("is_default", true);
  if ((time || place) && ev.status !== "draft") {
    after(async () => notifyEvt((await crewOf(ev.id, true)).filter((x) => x !== by), {
      title: `Changed: ${now.title}`,
      message: `New time or place: ${whenLabel(now.starts_at, now.ends_at, now.all_day)}${now.location ? `\n${now.location}` : ""}`,
      path: `/portal/events/${ev.id}`,
    }));
  }
  revalidatePath("/portal/events", "layout");
}

/** A one-off that starts repeating (or a series that stops) keeps its team event on the first date. */
export async function rekeyTeamEvent(admin: Admin, calId: string, before: { rrule: string | null; starts_at: string }, after_: { rrule: string | null; starts_at: string }) {
  if (Boolean(before.rrule) === Boolean(after_.rrule)) return;
  await admin.from("evt_events").update({ occurrence: after_.rrule ? isoKey(after_.starts_at) : "" })
    .eq("calendar_event_id", calId).eq("occurrence", before.rrule ? isoKey(before.starts_at) : "");
}

/** One approved, shared date on the Calendar, read with the person's own rights. Null when it isn't there (or they can't see it). */
export async function calendarDate(sb: Awaited<ReturnType<typeof createClient>>, calId: string, occ: string): Promise<Occurrence | null> {
  const { data } = await sb.from("calendar_events").select(EVENT_COLS).eq("id", calId).eq("status", "approved").eq("is_private", false).maybeSingle();
  const row = data as CalendarEventRow | null;
  if (!row || (row.rrule && Number.isNaN(Date.parse(occ)))) return null;
  // A single date may have been moved, so look a month each way for it.
  const at = Date.parse(row.rrule ? occ : row.starts_at);
  const month = 31 * 86400_000;
  const end = Math.max(at, row.rrule ? 0 : Date.parse(row.ends_at)) + month;
  const all = await expandRows(sb, [row], new Date(at - month).toISOString(), new Date(end).toISOString());
  const key = row.rrule ? isoKey(occ) : "";
  return all.find((x) => x.occ.occurrence === key)?.occ ?? null;
}
