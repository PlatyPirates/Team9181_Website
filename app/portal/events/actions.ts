"use server";
import { revalidatePath, updateTag } from "next/cache";
import { headers } from "next/headers";
import { after } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { requireMember } from "@/lib/auth";
import { getEvtContext } from "@/lib/events-server";
import { AUDIENCES, HOURS_AS, EVT_PERMS, EVT_ROLE_KEYS, SCOPES, fromWall, whenLabel, type EvtEvent, type EvtPerm } from "@/lib/events";
import { SUBTEAMS } from "@/lib/profile";
import { queueGoogleSync } from "@/lib/calendar/google-sync";
import { crewOf, notifyEvt, organizersOf, parentsOf, withEvtPerm } from "@/lib/events-notify";
import { eventFolder, getFile, startUpload, trashFile } from "@/lib/events-drive";
import { ATT_BOARD_TAG } from "@/lib/attendance-server";

export type ActionState = { error?: string; ok?: boolean; message?: string; id?: string; savedAt?: number };

const UUID = /^[0-9a-f-]{36}$/i;
const DRIVE_ID = /^[\w-]{5,100}$/;
const str = (fd: FormData, k: string, max = 5000) => String(fd.get(k) ?? "").trim().slice(0, max);
const err = (e: unknown): ActionState => ({ error: (e instanceof Error ? e.message : "Couldn't save.").replace(/^.*?ERROR:\s*/, "") });
const nameOf = (m: { full_name: string; username: string }) => m.full_name || m.username;

async function ctx(path = "/portal/events") {
  const me = await requireMember(path);
  const c = await getEvtContext(me);
  return { me, c, sb: await createClient(), admin: createAdminClient() };
}

function refresh(id?: string) {
  revalidatePath("/portal/events", "layout");
  if (id) revalidatePath(`/portal/events/${id}`);
  revalidatePath("/portal");
}

async function manages(sb: Awaited<ReturnType<typeof createClient>>, id: string) {
  const { data } = await sb.rpc("evt_manages", { e: id });
  return data === true;
}

async function loadEv(admin: ReturnType<typeof createAdminClient>, id: string) {
  const { data } = await admin.from("evt_events").select("*").eq("id", id).maybeSingle();
  return data as (EvtEvent & { status: string }) | null;
}

// ---------------------------------------------------------------------------
// Calendar link: every team event is a Calendar event (one-off, All Members).
// ---------------------------------------------------------------------------
async function groupIds(admin: ReturnType<typeof createAdminClient>, makePublic: boolean) {
  const { data } = await admin.from("calendar_groups").select("id, kind").in("kind", ["all_members", "public"]);
  return (data ?? []).filter((g) => g.kind === "all_members" || (makePublic && g.kind === "public")).map((g) => g.id as string);
}

async function createCalendarEvent(admin: ReturnType<typeof createAdminClient>, ev: Pick<EvtEvent, "title" | "location" | "starts_at" | "ends_at" | "all_day" | "summary" | "type_key">, by: string, makePublic: boolean) {
  const { data: t } = await admin.from("evt_types").select("category_id").eq("key", ev.type_key).maybeSingle();
  const { data, error } = await admin.from("calendar_events").insert({
    title: ev.title, location: ev.location, starts_at: ev.starts_at, ends_at: ev.ends_at, all_day: ev.all_day,
    description: ev.summary, category_id: t?.category_id ?? null, status: "approved", created_by: by, updated_by: by,
  }).select("id").single();
  if (error || !data) throw new Error(error?.message ?? "Couldn't add it to the Calendar.");
  const groups = await groupIds(admin, makePublic);
  if (groups.length) await admin.from("calendar_event_groups").insert(groups.map((group_id) => ({ event_id: data.id, group_id })));
  queueGoogleSync();
  revalidatePath("/portal/calendar");
  return data.id as string;
}

async function syncCalendar(admin: ReturnType<typeof createAdminClient>, ev: EvtEvent, by: string) {
  if (!ev.calendar_event_id) return;
  if (!ev.occurrence) {
    await admin.from("calendar_events").update({
      title: ev.title, location: ev.location, starts_at: ev.starts_at, ends_at: ev.ends_at, all_day: ev.all_day, updated_by: by,
    }).eq("id", ev.calendar_event_id);
  } else {
    await admin.from("calendar_event_exceptions").upsert({
      event_id: ev.calendar_event_id, original_start: ev.occurrence, kind: "modified", starts_at: ev.starts_at, ends_at: ev.ends_at,
      title: ev.title, location: ev.location, updated_by: by,
    }, { onConflict: "event_id,original_start" });
  }
  queueGoogleSync();
  revalidatePath("/portal/calendar");
}

async function setupNewEvent(admin: ReturnType<typeof createAdminClient>, id: string, ev: Pick<EvtEvent, "starts_at" | "ends_at">, organizers: string[], by: string) {
  await admin.from("evt_private").upsert({ event_id: id }, { onConflict: "event_id", ignoreDuplicates: true });
  const { count } = await admin.from("evt_shifts").select("id", { count: "exact", head: true }).eq("event_id", id);
  if (!count) await admin.from("evt_shifts").insert({ event_id: id, label: "Whole event", starts_at: ev.starts_at, ends_at: ev.ends_at, is_default: true });
  const rows = Array.from(new Set(organizers)).map((member_id) => ({ event_id: id, member_id, added_by: by }));
  if (rows.length) await admin.from("evt_organizers").upsert(rows, { onConflict: "event_id,member_id", ignoreDuplicates: true });
}

// ---------------------------------------------------------------------------
// Create, pitch, edit
// ---------------------------------------------------------------------------
function readFields(fd: FormData) {
  const title = str(fd, "title", 200);
  if (!title) return { error: "Give the event a title." } as const;
  const date = str(fd, "date", 10);
  const endDate = str(fd, "end_date", 10) || date;
  const allDay = fd.get("all_day") === "on";
  const starts = fromWall(date, allDay ? "00:00" : str(fd, "start", 5));
  let ends = fromWall(endDate, allDay ? "00:00" : str(fd, "end", 5));
  if (!starts || !ends) return { error: "Pick the date and times." } as const;
  if (allDay) ends = new Date(Date.parse(ends) + 86400_000).toISOString();
  if (Date.parse(ends) <= Date.parse(starts)) return { error: "The event ends before it starts." } as const;
  const scope = str(fd, "scope", 20);
  const subteam = str(fd, "subteam", 40);
  const closesDate = str(fd, "closes_date", 10);
  const closes = closesDate ? fromWall(closesDate, str(fd, "closes_time", 5) || "23:59") : null;
  const ratio = Number(str(fd, "students_per_adult", 3));
  const travel = Number(str(fd, "travel_hours", 5));
  return {
    title,
    type_key: str(fd, "type", 40),
    location: str(fd, "location", 300) || null,
    starts_at: starts,
    ends_at: ends,
    all_day: allDay,
    summary: str(fd, "summary", 5000) || null,
    signup_scope: SCOPES.some((s) => s.key === scope) ? scope : "everyone",
    scope_subteam: scope === "subteam" && (SUBTEAMS as readonly string[]).includes(subteam) ? subteam : null,
    needs_parent_ok: fd.get("needs_parent_ok") === "on",
    closes_at: closes,
    students_per_adult: ratio >= 1 && ratio <= 50 ? Math.round(ratio) : null,
    reflection_required: fd.get("reflection_required") === "on",
    travel_hours: travel > 0 && travel <= 24 ? Math.round(travel * 4) / 4 : 0,
  };
}

export async function saveEvent(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, c, sb, admin } = await ctx();
    const f = readFields(fd);
    if ("error" in f) return { error: f.error };
    if (f.signup_scope === "subteam" && !f.scope_subteam) return { error: "Pick the subteam." };
    const { data: type } = await sb.from("evt_types").select("key, archived").eq("key", f.type_key).maybeSingle();
    if (!type || type.archived) return { error: "Pick an event type." };
    const id = str(fd, "id", 40);
    const mode = str(fd, "mode", 10);

    if (id) {
      if (!UUID.test(id) || !(await manages(sb, id))) return { error: "Only the organizers can edit this event." };
      const before = await loadEv(admin, id);
      if (!before) return { error: "That event no longer exists." };
      const { error } = await admin.from("evt_events").update({ ...f, updated_at: new Date().toISOString() }).eq("id", id);
      if (error) return { error: error.message };
      const after_ = { ...before, ...f } as EvtEvent;
      await admin.from("evt_shifts").update({ starts_at: f.starts_at, ends_at: f.ends_at }).eq("event_id", id).eq("is_default", true);
      if (["draft", "open", "closed"].includes(before.status)) await syncCalendar(admin, after_, me.id);
      const moved = before.starts_at !== f.starts_at || before.ends_at !== f.ends_at || (before.location ?? "") !== (f.location ?? "");
      if (moved && ["open", "closed"].includes(before.status)) {
        after(async () => notifyEvt((await crewOf(id, true)).filter((x) => x !== me.id), {
          title: `Changed: ${f.title}`,
          message: `New time or place: ${whenLabel(f.starts_at, f.ends_at, f.all_day)}${f.location ? `\n${f.location}` : ""}`,
          path: `/portal/events/${id}`,
        }));
      }
      refresh(id);
      return { ok: true, id, message: "Saved." };
    }

    if (mode === "pitch") {
      if (!c.can("pitch")) return { error: "You don't have permission to pitch events." };
      const { data, error } = await admin.from("evt_events").insert({
        ...f, status: "pitch", pitched_by: me.id, created_by: me.id, pitch_note: str(fd, "pitch_note", 2000) || null,
      }).select("id").single();
      if (error || !data) return { error: error?.message ?? "Couldn't send it." };
      const { data: s } = await admin.from("evt_settings").select("pitch_alerts").maybeSingle();
      if (s?.pitch_alerts !== false) {
        after(async () => notifyEvt((await withEvtPerm("approve_pitches")).filter((x) => x !== me.id), {
          title: `Event pitch: ${f.title}`,
          message: `${nameOf(me)} pitched "${f.title}" for ${whenLabel(f.starts_at, f.ends_at, f.all_day)}.`,
          path: "/portal/events/pitches",
        }));
      }
      refresh();
      return { ok: true, id: data.id as string, message: "Pitch sent. A mentor or Lead will look at it." };
    }

    if (!c.can("create")) return { error: "You don't have permission to create events. Pitch it instead." };
    const status = str(fd, "status", 10) === "open" ? "open" : "draft";
    const calId = await createCalendarEvent(admin, f as EvtEvent, me.id, fd.get("public") === "on");
    const { data, error } = await admin.from("evt_events").insert({ ...f, status, calendar_event_id: calId, created_by: me.id }).select("id").single();
    if (error || !data) {
      await admin.from("calendar_events").delete().eq("id", calId);
      return { error: error?.message ?? "Couldn't create the event." };
    }
    await setupNewEvent(admin, data.id as string, f, [me.id], me.id);
    if (fd.get("scouting") === "on") {
      // The competition is saved either way. If this fails, its page still offers "Set up scouting".
      const { error: e2 } = await sb.rpc("sct_event_from_portal", { p_portal: data.id, p_code: str(fd, "scouting_code", 12) || null });
      if (e2) console.error("[events] scouting event:", e2.message);
    }
    refresh();
    return { ok: true, id: data.id as string, message: status === "open" ? "Event created and open for sign-up." : "Draft created. Add shifts and roles, then open it." };
  } catch (e) {
    return err(e);
  }
}

/** Competition → its scouting event, for one that was made without it. */
export async function setUpScouting(id: string): Promise<ActionState> {
  try {
    const { sb } = await ctx();
    if (!UUID.test(id)) return { error: "Unknown event." };
    const { error } = await sb.rpc("sct_event_from_portal", { p_portal: id });
    if (error) return { error: error.message };
    refresh(id);
    return { ok: true, message: "It's set up in the Competition app. Next, paste its teams and schedule there." };
  } catch (e) {
    return err(e);
  }
}

/** Scouting event → its competition here, as a Draft on the Calendar. */
export async function addFromScouting(scoutingId: string): Promise<ActionState> {
  try {
    const { me, c, sb, admin } = await ctx();
    if (!c.can("create")) return { error: "You don't have permission to create team events." };
    if (!UUID.test(scoutingId)) return { error: "Unknown event." };
    // Also checks that they may manage scouting events.
    const { data: now, error: e1 } = await sb.rpc("sct_portal_events", { p_event: scoutingId });
    if (e1) return { error: e1.message };
    const found = (now as { found: string | null } | null)?.found;
    if (found) {
      const { error } = await sb.rpc("sct_event_link", { p_event: scoutingId, p_portal: found });
      return error ? { error: error.message } : { ok: true, id: found, message: "Linked to the competition that's already in Team Events." };
    }
    const { data: s } = await admin.from("sct_events").select("name, starts_on, ends_on").eq("id", scoutingId).maybeSingle();
    if (!s) return { error: "That event no longer exists." };
    if (!s.starts_on) return { error: "Add the first and last day, save, then try again." };
    const { data: t } = await sb.from("evt_types").select("key").eq("hour_type", "competition").eq("archived", false).order("sort").limit(1).maybeSingle();
    if (!t) return { error: "Team Events has no competition type. A Lead can add one in its settings." };
    const starts = fromWall(s.starts_on as string, "00:00"), last = fromWall((s.ends_on ?? s.starts_on) as string, "00:00");
    if (!starts || !last || Date.parse(last) < Date.parse(starts)) return { error: "The last day is before the first day." };
    const f = {
      title: s.name as string, type_key: t.key as string, location: null, summary: null, all_day: true,
      starts_at: starts, ends_at: new Date(Date.parse(last) + 86400_000).toISOString(),
    };
    const calId = await createCalendarEvent(admin, f, me.id, false);
    const { data, error } = await admin.from("evt_events").insert({ ...f, status: "draft", calendar_event_id: calId, created_by: me.id }).select("id").single();
    if (error || !data) {
      await admin.from("calendar_events").delete().eq("id", calId);
      return { error: error?.message ?? "Couldn't add it to Team Events." };
    }
    await setupNewEvent(admin, data.id as string, f, [me.id], me.id);
    const { error: e2 } = await sb.rpc("sct_event_link", { p_event: scoutingId, p_portal: data.id });
    refresh();
    if (e2) return { error: `It's in Team Events, but linking it failed: ${e2.message}` };
    return { ok: true, id: data.id as string, message: "Added to Team Events as a Draft, and to the Calendar." };
  } catch (e) {
    return err(e);
  }
}

/** Approver: approve (it becomes a Draft on the Calendar) or decline a pitch. */
export async function decidePitch(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, c, admin } = await ctx();
    if (!c.can("approve_pitches")) return { error: "You don't have permission to approve pitches." };
    const id = str(fd, "id", 40);
    const ev = UUID.test(id) ? await loadEv(admin, id) : null;
    if (!ev || ev.status !== "pitch") return { error: "That pitch was already decided." };
    const approve = str(fd, "decision", 10) === "approve";
    const note = str(fd, "note", 1000) || null;
    const now = new Date().toISOString();
    if (approve) {
      const calId = await createCalendarEvent(admin, ev, me.id, false);
      const { error } = await admin.from("evt_events").update({ status: "draft", calendar_event_id: calId, decided_by: me.id, decided_at: now, decision_note: note, updated_at: now }).eq("id", id);
      if (error) return { error: error.message };
      await setupNewEvent(admin, id, ev, [ev.pitched_by, me.id].filter(Boolean) as string[], me.id);
    } else {
      const { error } = await admin.from("evt_events").update({ status: "declined", decided_by: me.id, decided_at: now, decision_note: note, updated_at: now }).eq("id", id);
      if (error) return { error: error.message };
    }
    after(() => notifyEvt([ev.pitched_by], {
      title: approve ? `Approved: ${ev.title}` : `Not this time: ${ev.title}`,
      message: approve
        ? `${nameOf(me)} approved your pitch. You're an organizer: add shifts and roles, then open it for sign-up.${note ? `\n\n${note}` : ""}`
        : `${nameOf(me)} declined your pitch.${note ? `\n\n${note}` : ""}`,
      path: `/portal/events/${id}`,
    }));
    refresh(id);
    return { ok: true, id, message: approve ? "Approved. It's a Draft on the Calendar now." : "Declined." };
  } catch (e) {
    return err(e);
  }
}

/** Calendar event → team event (adds a sign-up sheet to it). */
export async function linkCalendarEvent(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, c, sb, admin } = await ctx();
    if (!c.can("create")) return { error: "You don't have permission to create team events." };
    const calId = str(fd, "calendar_event_id", 40);
    const occ = str(fd, "occurrence", 40);
    const type = str(fd, "type", 40);
    if (!UUID.test(calId)) return { error: "Unknown Calendar event." };
    const { data: cal } = await admin.from("calendar_events").select("id, title, location, starts_at, ends_at, all_day, description, rrule").eq("id", calId).maybeSingle();
    if (!cal) return { error: "That Calendar event no longer exists." };
    const { data: t } = await sb.from("evt_types").select("key").eq("key", type).maybeSingle();
    if (!t) return { error: "Pick an event type." };
    let starts = cal.starts_at as string;
    let ends = cal.ends_at as string;
    let title = cal.title as string;
    let location = cal.location as string | null;
    const occurrence = cal.rrule && occ ? new Date(occ).toISOString() : "";
    if (occurrence) {
      const dur = Date.parse(ends) - Date.parse(starts);
      const { data: ex } = await admin.from("calendar_event_exceptions").select("*").eq("event_id", calId).eq("original_start", occurrence).maybeSingle();
      starts = (ex?.starts_at as string) ?? occurrence;
      ends = (ex?.ends_at as string) ?? new Date(Date.parse(occurrence) + dur).toISOString();
      title = (ex?.title as string) ?? title;
      location = (ex?.location as string | null) ?? location;
    }
    const { data: existing } = await admin.from("evt_events").select("id").eq("calendar_event_id", calId).eq("occurrence", occurrence).not("status", "in", "(declined,cancelled)").maybeSingle();
    if (existing) return { ok: true, id: existing.id as string };
    const row = {
      calendar_event_id: calId, occurrence, type_key: type, status: "draft", title, location, starts_at: starts, ends_at: ends,
      all_day: !!cal.all_day, summary: (cal.description as string | null) ?? null, created_by: me.id,
    };
    const { data, error } = await admin.from("evt_events").insert(row).select("id").single();
    if (error || !data) return { error: error?.message ?? "Couldn't add the sign-up sheet." };
    await setupNewEvent(admin, data.id as string, row as unknown as EvtEvent, [me.id], me.id);
    refresh();
    return { ok: true, id: data.id as string, message: "Sign-up sheet added as a Draft." };
  } catch (e) {
    return err(e);
  }
}

/** Open, close, back to draft, or cancel. */
export async function setEventStatus(id: string, status: "draft" | "open" | "closed" | "cancelled"): Promise<ActionState> {
  try {
    const { me, sb, admin } = await ctx();
    if (!UUID.test(id) || !(await manages(sb, id))) return { error: "Only the organizers can do that." };
    const ev = await loadEv(admin, id);
    if (!ev) return { error: "That event no longer exists." };
    if (ev.status === "done") return { error: "This event is Done. A Lead can reopen it first." };
    if (!["draft", "open", "closed", "cancelled"].includes(status)) return { error: "Unknown status." };
    const now = new Date().toISOString();
    const { error } = await admin.from("evt_events").update({ status, updated_at: now, cancelled_at: status === "cancelled" ? now : null }).eq("id", id);
    if (error) return { error: error.message };
    if (status === "cancelled") {
      if (ev.calendar_event_id && !ev.occurrence) {
        await admin.from("calendar_events").update({ title: `Cancelled: ${ev.title}`.slice(0, 200), updated_by: me.id }).eq("id", ev.calendar_event_id);
        queueGoogleSync();
      }
      after(async () => notifyEvt((await crewOf(id, true)).filter((x) => x !== me.id), {
        title: `Cancelled: ${ev.title}`,
        message: `${ev.title} on ${whenLabel(ev.starts_at, ev.ends_at, ev.all_day)} is cancelled.`,
        path: `/portal/events/${id}`,
      }));
    }
    refresh(id);
    return { ok: true, message: { draft: "Back to Draft.", open: "Open for sign-up.", closed: "Sign-ups closed.", cancelled: "Cancelled. Everyone signed up was told." }[status] };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------------------
// Shifts, roles, organizers (edit page)
// ---------------------------------------------------------------------------
interface ShiftIn { id?: string; label: string; date: string; start: string; end: string; capacity: string; min_needed: string }
interface RoleIn { id?: string; name: string; capacity: string; badge_id: string }

export async function saveShiftsRoles(id: string, shifts: ShiftIn[], roles: RoleIn[]): Promise<ActionState> {
  try {
    const { sb, admin } = await ctx();
    if (!UUID.test(id) || !(await manages(sb, id))) return { error: "Only the organizers can do that." };
    const ev = await loadEv(admin, id);
    if (!ev) return { error: "That event no longer exists." };
    if (!shifts.length) return { error: "Keep at least one shift." };
    const num = (v: string) => { const n = Number(v); return v.trim() && n >= 1 ? Math.min(1000, Math.round(n)) : null; };
    const shiftRows = [];
    for (const [i, s] of shifts.entries()) {
      const label = s.label.trim().slice(0, 80);
      const a = fromWall(s.date, s.start);
      const b = fromWall(s.date, s.end);
      if (!label) return { error: `Shift ${i + 1} needs a name.` };
      if (!a || !b || Date.parse(b) <= Date.parse(a)) return { error: `Check the times for "${label}".` };
      shiftRows.push({ ...(s.id && UUID.test(s.id) ? { id: s.id } : {}), event_id: id, label, starts_at: a, ends_at: b, capacity: num(s.capacity), min_needed: num(s.min_needed), sort: i, is_default: false });
    }
    const { data: oldShifts } = await admin.from("evt_shifts").select("id").eq("event_id", id);
    const keep = new Set(shiftRows.map((r) => (r as { id?: string }).id).filter(Boolean));
    const gone = (oldShifts ?? []).map((r) => r.id as string).filter((x) => !keep.has(x));
    if (gone.length) {
      const { count } = await admin.from("evt_signups").select("id", { count: "exact", head: true }).in("shift_id", gone).neq("status", "dropped");
      if (count) return { error: "A shift you removed still has people signed up. Move them first, or drop them from the crew list." };
      await admin.from("evt_shifts").delete().in("id", gone);
    }
    for (const r of shiftRows) {
      const { error } = "id" in r ? await admin.from("evt_shifts").update(r).eq("id", r.id as string).eq("event_id", id) : await admin.from("evt_shifts").insert(r);
      if (error) return { error: error.message };
    }
    const roleRows = roles.filter((r) => r.name.trim()).map((r, i) => ({
      ...(r.id && UUID.test(r.id) ? { id: r.id } : {}), event_id: id, name: r.name.trim().slice(0, 60), capacity: num(r.capacity),
      badge_id: UUID.test(r.badge_id) ? r.badge_id : null, sort: i,
    }));
    const { data: oldRoles } = await admin.from("evt_roles").select("id").eq("event_id", id);
    const keepR = new Set(roleRows.map((r) => (r as { id?: string }).id).filter(Boolean));
    const goneR = (oldRoles ?? []).map((r) => r.id as string).filter((x) => !keepR.has(x));
    if (goneR.length) await admin.from("evt_roles").delete().in("id", goneR);
    for (const r of roleRows) {
      const { error } = "id" in r ? await admin.from("evt_roles").update(r).eq("id", r.id as string).eq("event_id", id) : await admin.from("evt_roles").insert(r);
      if (error) return { error: error.message };
    }
    refresh(id);
    return { ok: true, message: "Shifts and roles saved." };
  } catch (e) {
    return err(e);
  }
}

export async function setOrganizers(id: string, memberIds: string[]): Promise<ActionState> {
  try {
    const { me, sb, admin } = await ctx();
    if (!UUID.test(id) || !(await manages(sb, id))) return { error: "Only the organizers can do that." };
    const ids = Array.from(new Set(memberIds.filter((x) => UUID.test(x))));
    if (!ids.length) return { error: "Keep at least one organizer." };
    await admin.from("evt_organizers").delete().eq("event_id", id).not("member_id", "in", `(${ids.join(",")})`);
    await admin.from("evt_organizers").upsert(ids.map((member_id) => ({ event_id: id, member_id, added_by: me.id })), { onConflict: "event_id,member_id", ignoreDuplicates: true });
    refresh(id);
    return { ok: true, message: "Organizers saved." };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------------------
// Sign-ups
// ---------------------------------------------------------------------------
export async function signUp(eventId: string, shiftId: string, memberId: string, roleId: string | null, kind: "member" | "helper"): Promise<ActionState> {
  try {
    const { me, sb, admin } = await ctx();
    if (![eventId, shiftId, memberId].every((x) => UUID.test(x))) return { error: "Something's off with that sign-up." };
    const { data, error } = await sb.rpc("evt_signup", { p_shift: shiftId, p_member: memberId, p_role: roleId && UUID.test(roleId) ? roleId : null, p_kind: kind });
    if (error) return { error: error.message };
    const r = data as { status: string; wait_pos: number | null; parent_ok: string };
    const ev = await loadEv(admin, eventId);
    if (ev && r.parent_ok === "pending") {
      const { data: p } = await admin.from("profiles").select("full_name, username").eq("id", memberId).maybeSingle();
      after(async () => notifyEvt(await parentsOf(memberId), {
        title: `Parent OK needed: ${ev.title}`,
        message: `${p ? nameOf(p as { full_name: string; username: string }) : "Your student"} signed up for ${ev.title} (${whenLabel(ev.starts_at, ev.ends_at, ev.all_day)}). This event needs a parent's OK.`,
        path: `/portal/events/${eventId}`,
      }));
    }
    if (memberId !== me.id && ev && !(await parentsOf(memberId)).includes(me.id)) {
      after(() => notifyEvt([memberId], { title: `You're on the crew: ${ev.title}`, message: `${nameOf(me)} added you to ${ev.title} (${whenLabel(ev.starts_at, ev.ends_at, ev.all_day)}).`, path: `/portal/events/${eventId}` }));
    }
    refresh(eventId);
    return {
      ok: true,
      message: r.status === "waitlist" ? `That's full, so you're #${r.wait_pos} on the waitlist. We'll tell you if a spot opens.`
        : r.parent_ok === "pending" ? "Signed up. A parent needs to OK it; we sent them a note." : "You're on the crew list!",
    };
  } catch (e) {
    return err(e);
  }
}

export async function dropSignup(signupId: string): Promise<ActionState> {
  try {
    const { sb, admin } = await ctx();
    if (!UUID.test(signupId)) return { error: "Unknown sign-up." };
    const { data, error } = await sb.rpc("evt_drop", { p_signup: signupId });
    if (error) return { error: error.message };
    const r = data as { promoted: string | null; ask_organizer: boolean; event_id: string };
    const ev = await loadEv(admin, r.event_id);
    if (ev && r.promoted) {
      after(() => notifyEvt([r.promoted], { title: `A spot opened: ${ev.title}`, message: `You're off the waitlist and on the crew for ${ev.title} (${whenLabel(ev.starts_at, ev.ends_at, ev.all_day)}).`, path: `/portal/events/${ev.id}` }));
    }
    if (ev && r.ask_organizer) {
      after(async () => notifyEvt(await organizersOf(ev.id), { title: `Someone dropped: ${ev.title}`, message: "The event is close, so nobody was moved off the waitlist automatically. Open the crew list to pick who goes.", path: `/portal/events/${ev.id}` }));
    }
    refresh(r.event_id);
    return { ok: true, message: r.promoted ? "Dropped. The next person on the waitlist got your spot." : "Dropped." };
  } catch (e) {
    return err(e);
  }
}

export async function setSignupStatus(signupId: string, status: "going" | "waitlist" | "dropped"): Promise<ActionState> {
  try {
    const { sb, admin } = await ctx();
    if (!UUID.test(signupId)) return { error: "Unknown sign-up." };
    const { data, error } = await sb.rpc("evt_set_signup", { p_signup: signupId, p_status: status });
    if (error) return { error: error.message };
    const { data: s } = await admin.from("evt_signups").select("event_id").eq("id", signupId).maybeSingle();
    if (status === "going" && s) {
      const ev = await loadEv(admin, s.event_id as string);
      if (ev) after(() => notifyEvt([(data as { member_id: string }).member_id], { title: `You're on the crew: ${ev.title}`, message: `You're in for ${ev.title} (${whenLabel(ev.starts_at, ev.ends_at, ev.all_day)}).`, path: `/portal/events/${ev.id}` }));
    }
    refresh(s?.event_id as string | undefined);
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function answerParentOk(signupId: string, ok: boolean): Promise<ActionState> {
  try {
    const { me, sb, admin } = await ctx();
    if (!UUID.test(signupId)) return { error: "Unknown sign-up." };
    const { data, error } = await sb.rpc("evt_parent_ok", { p_signup: signupId, p_ok: ok });
    if (error) return { error: error.message };
    const r = data as { event_id: string; member_id: string };
    const ev = await loadEv(admin, r.event_id);
    if (ev) {
      after(async () => notifyEvt([r.member_id, ...(ok ? [] : await organizersOf(ev.id))], {
        title: ok ? `Parent OK: ${ev.title}` : `No parent OK: ${ev.title}`,
        message: `${nameOf(me)} ${ok ? "said OK" : "said not this time"} for ${ev.title}.`,
        path: `/portal/events/${ev.id}`,
      }));
    }
    refresh(r.event_id);
    return { ok: true, message: ok ? "Thanks, they're all set." : "Got it. The organizers were told." };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------------------
// Check-in and Done
// ---------------------------------------------------------------------------
export async function checkPerson(eventId: string, memberId: string, action: "in" | "out" | "undo" | "present", override = false): Promise<ActionState & { needsOk?: boolean }> {
  try {
    const { sb } = await ctx();
    if (!UUID.test(eventId) || !UUID.test(memberId)) return { error: "Unknown person." };
    const { data, error } = await sb.rpc("evt_check", { p_event: eventId, p_member: memberId, p_action: action, p_override: override });
    if (error) return { error: error.message };
    const r = data as { ok: boolean; error?: string; needs_ok?: boolean };
    if (!r.ok) return { error: r.error, needsOk: r.needs_ok };
    revalidatePath(`/portal/events/${eventId}/checkin`);
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function selfCheck(eventId: string, code: string, action: "in" | "out"): Promise<ActionState> {
  try {
    const { sb } = await ctx();
    if (!UUID.test(eventId)) return { error: "Unknown event." };
    const { data, error } = await sb.rpc("evt_self_check", { p_event: eventId, p_code: code.slice(0, 12), p_action: action });
    if (error) return { error: error.message };
    const r = data as { ok: boolean; error?: string; walkup?: boolean };
    if (!r.ok) return { error: r.error };
    refresh(eventId);
    return { ok: true, message: action === "in" ? (r.walkup ? "Checked in as a walk-up. Welcome aboard!" : "Checked in. Welcome aboard!") : "Checked out. Thanks for helping!" };
  } catch (e) {
    return err(e);
  }
}

/** After an event is marked Done: refresh the hours pages, ask for reflections, say what happened. */
async function finished(admin: ReturnType<typeof createAdminClient>, eventId: string, r: { sessions: number; counted?: boolean }, askReflections = true): Promise<ActionState> {
  updateTag(ATT_BOARD_TAG);
  revalidatePath("/portal/attendance", "layout");
  const ev = await loadEv(admin, eventId);
  if (askReflections && ev?.reflection_required) {
    const { data: ch } = await admin.from("evt_checkins").select("member_id").eq("event_id", eventId);
    after(() => notifyEvt((ch ?? []).map((x) => x.member_id as string), { title: `Reflection: ${ev.title}`, message: "Write a few lines about what you did at the event and what you took away.", path: `/portal/events/${eventId}#reflection` }));
  }
  refresh(eventId);
  if (r.counted === false) return { ok: true, message: "Done. This event's hours aren't counted in Attendance / Hours." };
  const n = r.sessions;
  return { ok: true, message: `Done. ${n} ${n === 1 ? "person's" : "people's"} hours went into Attendance / Hours.` };
}

export async function finishEvent(eventId: string): Promise<ActionState> {
  try {
    const { sb, admin } = await ctx();
    if (!UUID.test(eventId)) return { error: "Unknown event." };
    const { data, error } = await sb.rpc("evt_finish", { p_event: eventId });
    if (error) return { error: error.message };
    return await finished(admin, eventId, data as { sessions: number; counted?: boolean });
  } catch (e) {
    return err(e);
  }
}

/**
 * Lead override: type in hours for people who never checked in or out, and mark
 * the event Done. `rows` holds only the people to change; 0 hours takes someone
 * off. The database checks the permission and logs every change.
 */
export async function closeWithHours(eventId: string, rows: { member_id: string; hours: number }[], hoursAs: string, reason: string): Promise<ActionState> {
  try {
    const { sb, admin } = await ctx();
    if (!UUID.test(eventId) || !Array.isArray(rows) || rows.length > 500 || !rows.every((r) => UUID.test(r.member_id))) return { error: "Something's off with that list. Reload the page and try again." };
    if (!rows.every((r) => Number.isFinite(r.hours) && r.hours >= 0 && r.hours <= 100)) return { error: "Hours have to be between 0 and 100." };
    if (!HOURS_AS.some((h) => h.key === hoursAs)) return { error: "Pick what these hours count as." };
    const before = await loadEv(admin, eventId);
    const { data, error } = await sb.rpc("evt_lead_hours", {
      p_event: eventId, p_rows: rows.map((r) => ({ member_id: r.member_id, hours: r.hours })), p_hours_as: hoursAs, p_reason: reason.trim().slice(0, 500),
    });
    if (error) return { error: error.message };
    return await finished(admin, eventId, data as { sessions: number; counted?: boolean }, before?.status !== "done");
  } catch (e) {
    return err(e);
  }
}

export async function reopenEvent(eventId: string): Promise<ActionState> {
  try {
    const { sb } = await ctx();
    const { error } = await sb.rpc("evt_reopen", { p_event: eventId });
    if (error) return { error: error.message };
    updateTag(ATT_BOARD_TAG);
    refresh(eventId);
    return { ok: true, message: "Reopened. Its hours are out of Attendance until it's marked Done again." };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------------------
// Wrap-up, reflections
// ---------------------------------------------------------------------------
export async function saveWrapup(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { sb, admin } = await ctx();
    const id = str(fd, "id", 40);
    if (!UUID.test(id) || !(await manages(sb, id))) return { error: "Only the organizers can fill in the wrap-up." };
    const reached = str(fd, "reached", 8);
    const links = str(fd, "media_links", 3000).split(/\s+/).filter((u) => /^https?:\/\/\S+$/i.test(u)).slice(0, 20);
    const { error } = await admin.from("evt_events").update({
      reached: reached ? Math.max(0, Math.min(1_000_000, Math.round(Number(reached) || 0))) : null,
      reached_estimate: fd.get("reached_estimate") === "on",
      audience: fd.getAll("audience").map(String).filter((a) => (AUDIENCES as readonly string[]).includes(a)),
      outcome: str(fd, "outcome", 2000) || null,
      partners: str(fd, "partners", 500) || null,
      media_links: links,
      updated_at: new Date().toISOString(),
    }).eq("id", id);
    if (error) return { error: error.message };
    await admin.from("evt_private").upsert({ event_id: id, highlights: str(fd, "highlights", 5000) || null }, { onConflict: "event_id" });
    refresh(id);
    return { ok: true, message: "Wrap-up saved.", savedAt: Date.now() };
  } catch (e) {
    return err(e);
  }
}

export async function saveReflection(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, sb } = await ctx();
    const id = str(fd, "id", 40);
    const body = str(fd, "body", 3000);
    if (!UUID.test(id)) return { error: "Unknown event." };
    if (body.length < 5) return { error: "Write a few words first." };
    const { error } = await sb.from("evt_reflections").upsert({
      event_id: id, member_id: me.id, body, ok_to_quote: fd.get("ok_to_quote") === "on", updated_at: new Date().toISOString(),
    }, { onConflict: "event_id,member_id" });
    if (error) return { error: error.message.includes("row-level") ? "Reflections open once you've been checked in at the event." : error.message };
    refresh(id);
    return { ok: true, message: "Reflection saved. Thanks!", savedAt: Date.now() };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------------------
// Photos and videos (Google Drive)
// ---------------------------------------------------------------------------
async function mayUpload(sb: Awaited<ReturnType<typeof createClient>>, eventId: string, uid: string) {
  if (await manages(sb, eventId)) return true;
  const [{ count: a }, { count: b }] = await Promise.all([
    sb.from("evt_signups").select("id", { count: "exact", head: true }).eq("event_id", eventId).eq("member_id", uid).eq("status", "going"),
    sb.from("evt_checkins").select("member_id", { count: "exact", head: true }).eq("event_id", eventId).eq("member_id", uid),
  ]);
  return (a ?? 0) + (b ?? 0) > 0;
}

const MAX_UPLOAD = 5 * 1024 ** 3; // 5 GB

export async function startMediaUpload(eventId: string, name: string, mime: string, size: number): Promise<ActionState & { url?: string }> {
  try {
    const { me, sb, admin } = await ctx();
    if (!UUID.test(eventId)) return { error: "Unknown event." };
    if (!/^(image|video)\//.test(mime)) return { error: "Only photos and videos can go in the event folder." };
    if (!(size > 0) || size > MAX_UPLOAD) return { error: "That file is too big (5 GB at most)." };
    if (!(await mayUpload(sb, eventId, me.id))) return { error: "Only people on the crew list can add photos and videos." };
    const ev = await loadEv(admin, eventId);
    if (!ev) return { error: "That event no longer exists." };
    const folder = await eventFolder(ev);
    const h = await headers();
    const origin = h.get("origin") ?? `https://${h.get("x-forwarded-host") ?? h.get("host")}`;
    const url = await startUpload(folder, name, mime, size, origin);
    return { ok: true, url };
  } catch (e) {
    return err(e);
  }
}

export async function finishMediaUpload(eventId: string, fileId: string): Promise<ActionState> {
  try {
    const { me, sb, admin } = await ctx();
    if (!UUID.test(eventId) || !/^[\w-]{10,100}$/.test(fileId)) return { error: "Unknown file." };
    if (!(await mayUpload(sb, eventId, me.id))) return { error: "Only people on the crew list can add photos and videos." };
    const ev = await loadEv(admin, eventId);
    const f = await getFile(fileId);
    if (!ev?.drive_folder_id || !f.parents?.includes(ev.drive_folder_id)) return { error: "That file isn't in this event's folder." };
    const { error } = await admin.from("evt_media").upsert({
      event_id: eventId, drive_file_id: f.id, name: f.name, mime: f.mimeType, size: f.size ? Number(f.size) : null, web_link: f.webViewLink ?? null, uploaded_by: me.id,
    }, { onConflict: "drive_file_id" });
    if (error) return { error: error.message };
    refresh(eventId);
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function setMediaShare(mediaId: string, on: boolean): Promise<ActionState> {
  try {
    const { me, c, admin } = await ctx();
    if (!c.can("share_media")) return { error: "Only mentors and Leads can mark media OK to share." };
    const { data, error } = await admin.from("evt_media").update({ share_ok: on, share_set_by: me.id }).eq("id", mediaId).select("event_id").maybeSingle();
    if (error) return { error: error.message };
    refresh(data?.event_id as string | undefined);
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function deleteMedia(mediaId: string): Promise<ActionState> {
  try {
    const { me, sb, admin } = await ctx();
    const { data: m } = await admin.from("evt_media").select("*").eq("id", mediaId).maybeSingle();
    if (!m) return { error: "Already gone." };
    if (m.uploaded_by !== me.id && !(await manages(sb, m.event_id as string))) return { error: "Only the person who added it or an organizer can remove it." };
    await trashFile(m.drive_file_id as string).catch(() => undefined);
    await admin.from("evt_media").delete().eq("id", mediaId);
    refresh(m.event_id as string);
    return { ok: true, message: "Removed (it's in the Drive trash for 30 days)." };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------------------
// My alerts
// ---------------------------------------------------------------------------
export async function saveAlerts(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, admin } = await ctx();
    const { error } = await admin.from("notification_prefs").upsert({
      user_id: me.id, evt_email: fd.get("evt_email") === "on", evt_push: fd.get("evt_push") === "on", updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });
    if (error) return { error: error.message };
    return { ok: true, message: "Saved.", savedAt: Date.now() };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------------------
// Admin: permissions, settings, types
// ---------------------------------------------------------------------------
const isPerm = (p: string): p is EvtPerm => (EVT_PERMS as readonly string[]).includes(p);

async function needPerm(p: EvtPerm) {
  const x = await ctx("/portal/events/admin");
  if (!x.c.can(p)) throw new Error("You don't have permission to do that.");
  return x;
}

export async function setRoleDefault(roleKey: string, perm: string, on: boolean): Promise<ActionState> {
  try {
    const { sb } = await needPerm("manage_permissions");
    if (!EVT_ROLE_KEYS.some((r) => r.key === roleKey) || roleKey === "team_admin" || !isPerm(perm)) return { error: "Unknown role or permission." };
    const { error } = on
      ? await sb.from("evt_role_defaults").upsert({ role_key: roleKey, perm }, { ignoreDuplicates: true })
      : await sb.from("evt_role_defaults").delete().eq("role_key", roleKey).eq("perm", perm);
    if (error) return { error: error.message };
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function setOverride(userId: string, perm: string, value: "role" | "on" | "off", expiresOn?: string | null, note?: string | null): Promise<ActionState> {
  try {
    const { me, sb } = await needPerm("manage_permissions");
    if (!isPerm(perm) || !UUID.test(userId)) return { error: "Unknown permission." };
    const { error } = value === "role"
      ? await sb.from("evt_perm_overrides").delete().eq("user_id", userId).eq("perm", perm)
      : await sb.from("evt_perm_overrides").upsert({
          user_id: userId, perm, allow: value === "on", set_by: me.id, set_at: new Date().toISOString(),
          expires_on: expiresOn && /^\d{4}-\d{2}-\d{2}$/.test(expiresOn) ? expiresOn : null, note: note?.slice(0, 300) || null,
        });
    if (error) return { error: error.message };
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function saveSettings(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { admin } = await needPerm("settings");
    const int = (k: string, lo: number, hi: number, d: number) => { const n = Math.round(Number(fd.get(k))); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
    const { error } = await admin.from("evt_settings").update({
      waitlist_cutoff_hours: int("waitlist_cutoff_hours", 0, 168, 24),
      short_shift_days: int("short_shift_days", 0, 30, 3),
      wrapup_reminder_days: int("wrapup_reminder_days", 0, 30, 2),
      checkin_default: fd.get("checkin_default") === "qr" ? "qr" : "list",
      noshow_visibility: fd.get("noshow_visibility") === "everyone" ? "everyone" : "staff",
      pitch_alerts: fd.get("pitch_alerts") === "on",
      updated_at: new Date().toISOString(),
    }).eq("id", true);
    if (error) return { error: error.message };
    refresh();
    return { ok: true, message: "Settings saved.", savedAt: Date.now() };
  } catch (e) {
    return err(e);
  }
}

export async function saveType(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { admin } = await needPerm("settings");
    const key = str(fd, "key", 31).toLowerCase();
    const isNew = fd.get("new") === "1";
    const name = str(fd, "name", 40);
    const color = str(fd, "color", 7);
    if (!/^[a-z][a-z0-9_]{1,30}$/.test(key)) return { error: "The short key is lowercase letters, numbers and _ (2 to 31 characters)." };
    if (!name) return { error: "Give the type a name." };
    const hour = str(fd, "hour_type", 20);
    const cat = str(fd, "category_id", 40);
    const row = {
      key, name, color: /^#[0-9a-f]{6}$/i.test(color) ? color : "#c2410c",
      hour_type: ["service", "outreach", "competition"].includes(hour) ? hour : null,
      category_id: UUID.test(cat) ? cat : null,
      reflection_required: fd.get("reflection_required") === "on",
      archived: fd.get("archived") === "on",
      sort: Math.round(Number(fd.get("sort")) || 100),
      drive_folder_id: DRIVE_ID.test(str(fd, "drive_folder_id", 100)) ? str(fd, "drive_folder_id", 100) : null,
      drive_folder_path: str(fd, "drive_folder_path", 500) || null,
      folder_pattern: str(fd, "folder_pattern", 200) || null,
    };
    if (!row.drive_folder_id) row.drive_folder_path = null;
    const { error } = isNew ? await admin.from("evt_types").insert(row) : await admin.from("evt_types").update(row).eq("key", key);
    if (error) return { error: error.code === "23505" ? "A type with that key already exists." : error.message };
    refresh();
    return { ok: true, message: `${name} saved.`, savedAt: Date.now() };
  } catch (e) {
    return err(e);
  }
}

export async function disconnectDrive(): Promise<ActionState> {
  try {
    const { admin } = await needPerm("settings");
    await admin.from("evt_drive").update({ refresh_token_enc: null, access_token_enc: null, access_expires_at: null, last_error: null }).eq("id", true);
    refresh();
    return { ok: true, message: "Disconnected. Files already in Drive stay there." };
  } catch (e) {
    return err(e);
  }
}

/** Settings: the team's default upload folder and subfolder pattern. */
export async function saveDriveDefaults(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { admin } = await needPerm("settings");
    const id = str(fd, "base_folder_id", 100);
    const pattern = str(fd, "folder_pattern", 200);
    const { error } = await admin.from("evt_drive").upsert({
      id: true,
      base_folder_id: DRIVE_ID.test(id) ? id : null,
      base_folder_path: DRIVE_ID.test(id) ? str(fd, "base_folder_path", 500) || null : null,
      folder_pattern: pattern || "{season} Season/{title}",
    });
    if (error) return { error: error.message };
    refresh();
    return { ok: true, message: "Saved", savedAt: Date.now() };
  } catch (e) {
    return err(e);
  }
}

/** Organizer: upload into a folder they picked, or (null) back to the automatic folder. */
export async function setEventFolder(eventId: string, folderId: string | null, path: string | null): Promise<ActionState> {
  try {
    const { sb, admin } = await ctx();
    if (!UUID.test(eventId) || !(await manages(sb, eventId))) return { error: "Only the organizers can change where uploads go." };
    if (folderId && !DRIVE_ID.test(folderId)) return { error: "Unknown folder." };
    const { error } = await admin.from("evt_events").update(folderId
      ? { drive_folder_id: folderId, drive_folder_path: (path ?? "").slice(0, 500) || null, drive_folder_picked: true }
      : { drive_folder_id: null, drive_folder_path: null, drive_folder_picked: false }).eq("id", eventId);
    if (error) return { error: error.message };
    refresh(eventId);
    return { ok: true, message: folderId ? "Uploads go to that folder now." : "Back to the automatic folder." };
  } catch (e) {
    return err(e);
  }
}
