import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { cacheLife, cacheTag } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { requireMember, type Member } from "@/lib/auth";
import { expandEvent } from "@/lib/calendar/recurrence";
import { rangeFilter } from "@/lib/calendar/server";
import type { ExceptionRow } from "@/lib/calendar/types";
import type { Board } from "@/lib/attendance-boards";
import { counts, todayYmd, type AttContext, type AttPerm, type Meeting, type Season, type Settings } from "@/lib/attendance";

export { weekStart } from "@/lib/attendance-boards";

export type SB = Awaited<ReturnType<typeof createClient>>;

export const getAttContext = cache(async (me: Member): Promise<AttContext> => {
  const sb = await createClient();
  const [{ data: perms }, { data: links }] = await Promise.all([
    sb.rpc("att_my_perms"),
    sb.from("guardian_links").select("student_id").eq("parent_id", me.id),
  ]);
  const set = new Set<AttPerm>(((perms as string[] | null) ?? []) as AttPerm[]);
  let students: { id: string; name: string }[] = [];
  const ids = (links ?? []).map((l) => l.student_id as string);
  if (ids.length) {
    const { data } = await sb.from("profiles").select("id, full_name, username").in("id", ids);
    students = (data ?? []).map((p) => ({ id: p.id as string, name: (p.full_name as string) || (p.username as string) }));
  }
  return { me, perms: set, can: (p) => set.has(p), students };
});

/** Signed-in member + Attendance context. With `perm`, people without any of them go to Attendance home. */
export async function requireAtt(path: string, perm?: AttPerm | AttPerm[]) {
  const me = await requireMember(path);
  const ctx = await getAttContext(me);
  if (!ctx.can("use") && !ctx.students.length && !ctx.can("metrics") && !ctx.can("approve_hours")) redirect("/portal");
  const need = perm == null ? [] : Array.isArray(perm) ? perm : [perm];
  if (need.length && !need.some((p) => ctx.can(p))) redirect("/portal/attendance");
  return ctx;
}

export async function getSettings(sb: SB): Promise<Settings> {
  // "*" so a column added by a newer migration that hasn't run yet just falls back to its default.
  const { data } = await sb.from("att_settings").select("*").maybeSingle();
  const d = (data ?? {}) as Partial<Settings>;
  return {
    student_kiosk_only: !!d.student_kiosk_only,
    online_rate: Number(d.online_rate ?? 1),
    auto_close_hours: Number(d.auto_close_hours ?? 4),
    close_students: Number(d.close_students ?? 23),
    close_adults: d.close_adults === null ? null : Number(d.close_adults ?? 23),
    fix_days: Number(d.fix_days ?? 14),
    max_session_hours: Number(d.max_session_hours ?? 12),
    auto_approve_minutes: Number(d.auto_approve_minutes ?? 0),
    qr_seconds: Number(d.qr_seconds ?? 30),
    search_mode: (d.search_mode ?? "pin") as Settings["search_mode"],
    search_needs_mentor: d.search_needs_mentor ?? true,
    meeting_categories: (d.meeting_categories ?? []) as string[],
    checkin_before_minutes: Number(d.checkin_before_minutes ?? 30),
    student_cutoff_minutes: Number(d.student_cutoff_minutes ?? 5),
    track_photo: (d.track_photo ?? "optional") as Settings["track_photo"],
    auto_scan: !!d.auto_scan,
    auto_in_before: Number(d.auto_in_before ?? 30),
    auto_in_after: Number(d.auto_in_after ?? 15),
    auto_out_before: Number(d.auto_out_before ?? 15),
    home_season: d.home_season ?? true,
    celebrate: d.celebrate ?? "fun",
    // Stored as hours_format ('decimal' | 'hm') + hours_decimals (0–3); combined here into one code.
    hours_format: (d as { hours_format?: string }).hours_format === "hm" ? "hm"
      : (`d${Math.min(3, Math.max(0, Number((d as { hours_decimals?: number }).hours_decimals ?? 2)))}` as Settings["hours_format"]),
  };
}

export async function getSeasons(sb: SB): Promise<Season[]> {
  const { data } = await sb.from("att_seasons").select("id, name, starts_on, ends_on").order("starts_on", { ascending: false });
  return (data ?? []) as Season[];
}

/** Leaderboards besides the seasons. Empty until 0105 has run. */
export async function getBoards(sb: SB): Promise<Board[]> {
  const { data } = await sb.from("att_boards").select("id, name, starts_on, ends_on, every, unit, on_home").order("created_at");
  return (data ?? []) as Board[];
}

/** The season covering today (latest start on or before today), else the newest. */
export function currentSeason(seasons: Season[], today = todayYmd()): Season | null {
  return seasons.find((s) => s.starts_on <= today && (!s.ends_on || s.ends_on >= today)) ?? seasons.find((s) => s.starts_on <= today) ?? seasons[0] ?? null;
}

export const ATT_MEETINGS_TAG = "att-meetings";

/**
 * Team meetings (Calendar events in the meeting categories) between two instants,
 * expanded into occurrences. Cached for 5 minutes and shared by every viewer, so
 * the away form, fix form and metrics don't re-read the calendar on each visit.
 */
export async function meetingsBetween(fromIso: string, toIso: string, categories: string[]): Promise<Meeting[]> {
  "use cache";
  cacheTag(ATT_MEETINGS_TAG);
  cacheLife("minutes");
  return meetingsUncached(fromIso, toIso, categories);
}

async function meetingsUncached(fromIso: string, toIso: string, categories: string[]): Promise<Meeting[]> {
  if (!categories.length) return [];
  const admin = createAdminClient();
  const { data: events } = await admin
    .from("calendar_events")
    .select("id, title, description, notes, location, starts_at, ends_at, all_day, rrule, rrule_until")
    .eq("status", "approved")
    .eq("all_day", false)
    .in("category_id", categories)
    .or(rangeFilter(fromIso, toIso));
  const list = events ?? [];
  if (!list.length) return [];
  const { data: ex } = await admin.from("calendar_event_exceptions").select("*").in("event_id", list.map((e) => e.id));
  const exBy = new Map<string, ExceptionRow[]>();
  for (const x of (ex ?? []) as ExceptionRow[]) exBy.set(x.event_id, [...(exBy.get(x.event_id) ?? []), x]);
  const out: Meeting[] = [];
  for (const ev of list) {
    for (const o of expandEvent(ev as Parameters<typeof expandEvent>[0], exBy.get(ev.id as string) ?? [], fromIso, toIso)) {
      out.push({ eventId: o.eventId, key: o.occurrence || new Date(o.start).toISOString(), title: o.title, start: o.start, end: o.end, location: o.location });
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

export async function peopleNames(sb: SB, ids: (string | null | undefined)[]): Promise<Record<string, string>> {
  const unique = Array.from(new Set(ids.filter(Boolean) as string[]));
  if (!unique.length) return {};
  const { data } = await sb.from("profiles").select("id, full_name, preferred_name, username").in("id", unique);
  return Object.fromEntries((data ?? []).map((p) => [p.id as string, (p.full_name as string) || (p.username as string)]));
}

/** Hours since a date for one member (closed sessions, online at the Lead's rate). */
export function sumHours(rows: { started_at: string; ended_at: string | null; online: boolean; excluded: boolean; kind?: string; review?: string | null }[], onlineRate: number): number {
  let h = 0;
  for (const r of rows) {
    if (!counts(r) || !r.ended_at) continue;
    h += ((Date.parse(r.ended_at) - Date.parse(r.started_at)) / 3600000) * (r.online ? onlineRate : 1);
  }
  return h;
}

/** Start of a Chicago day as an ISO instant. */
export function dayStartIso(ymd: string): string {
  // Noon UTC is always the same Chicago date; walk back to local midnight.
  const noon = new Date(`${ymd}T12:00:00Z`);
  const hourAtNoon = Number(noon.toLocaleString("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" }));
  return new Date(noon.getTime() - hourAtNoon * 3600000).toISOString();
}

export interface BoardRow {
  member_id: string; name: string; role: string; subteams: string[] | null; avatar_config: import("@/lib/profile").AvatarConfig | null;
  hours: number; days: number; live: boolean;
  /** Hours by kind (Attendance / Hours breakdown bar). */
  h_meeting: number; h_tracked: number; h_service: number; h_outreach: number; h_competition: number;
}
export const ATT_BOARD_TAG = "att-board";

/**
 * Leaderboard rows, cached for 5 minutes and shared by every viewer (the page
 * checks the viewer is a member before calling this). Fix approvals and Lead
 * edits refresh it at once with updateTag("att-board").
 */
export async function getBoard(from: string, to: string | null, board: "students" | "adults", subteam: string | null): Promise<BoardRow[]> {
  "use cache";
  cacheTag(ATT_BOARD_TAG);
  cacheLife({ stale: 300, revalidate: 300, expire: 3600 });
  const { data, error } = await createAdminClient().rpc("att_board", { p_from: from, p_to: to, p_board: board, p_subteam: subteam });
  if (error) console.error("[attendance] board", error.message);
  return ((data ?? []) as BoardRow[]).map((r) => ({
    ...r, hours: Number(r.hours), days: Number(r.days),
    h_meeting: Number(r.h_meeting ?? 0), h_tracked: Number(r.h_tracked ?? 0), h_service: Number(r.h_service ?? 0),
    h_outreach: Number(r.h_outreach ?? 0), h_competition: Number(r.h_competition ?? 0),
  }));
}

/**
 * Copy team meetings from the Calendar into att_meetings (yesterday through the
 * next 3 weeks) so the database can tell whether a check-in falls in a meeting
 * window. Runs hourly from the cron and right after calendar/settings saves.
 */
export async function syncMeetings(): Promise<number> {
  const admin = createAdminClient();
  const { data: s } = await admin.from("att_settings").select("meeting_categories").maybeSingle();
  const cats = ((s?.meeting_categories as string[] | null) ?? []);
  const from = new Date(Date.now() - 86400000).toISOString();
  const to = new Date(Date.now() + 21 * 86400000).toISOString();
  const list = cats.length ? await meetingsUncached(from, to, cats) : [];
  const rows = list.map((m) => ({ event_id: m.eventId, occ_start: new Date(m.key).toISOString(), title: m.title, starts_at: m.start, ends_at: m.end }));
  const { data, error } = await admin.rpc("att_sync_meetings", { p_from: from, p_to: to, p_rows: rows });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}

/** Hourly from the cron (cheap check first). */
export async function syncMeetingsIfStale(): Promise<number | "fresh"> {
  const { data } = await createAdminClient().from("att_settings").select("meetings_synced_at").maybeSingle();
  const at = data?.meetings_synced_at ? Date.parse(data.meetings_synced_at as string) : 0;
  if (Date.now() - at < 55 * 60000) return "fresh";
  return syncMeetings();
}

/** Signed links (1 hour) for tracked-hours photos. Only call after checking the viewer may see them. */
export async function signTrackPhotos(paths: (string | null | undefined)[]): Promise<Record<string, string>> {
  const unique = Array.from(new Set(paths.filter(Boolean) as string[]));
  if (!unique.length) return {};
  try {
    const { data } = await createAdminClient().storage.from("attendance").createSignedUrls(unique, 3600);
    const out: Record<string, string> = {};
    for (const d of data ?? []) if (d.path && d.signedUrl) out[d.path] = d.signedUrl;
    return out;
  } catch {
    return {};
  }
}
