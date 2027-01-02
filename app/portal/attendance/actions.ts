"use server";
// Attendance server actions. Check in / out does NOT come through here: the
// browser calls the att_check() database function directly (no Vercel CPU).
// These are the rarer things: fixes, approvals, away notices, preferences and
// the Lead/mentor tools. Each one is a single database call plus, where
// someone should hear about it, an alert sent after the response.
import { after } from "next/server";
import { revalidatePath, updateTag } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { requireMember } from "@/lib/auth";
import { getAttContext, syncMeetings, ATT_MEETINGS_TAG } from "@/lib/attendance-server";
import { fromLocalInput, type AttPerm } from "@/lib/attendance";
import { notifyFixDecided, notifyFixRequested, notifyHoursDecided } from "@/lib/attendance-notify";

export type ActionState = { error?: string; ok?: boolean; message?: string; savedAt?: number; code?: string };

const UUID = /^[0-9a-f-]{36}$/i;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const clean = (m: string) => m.replace(/^.*?ERROR:\s*/, "");
const fail = (e: unknown): ActionState => ({ error: clean(e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : "Couldn't save.") });
const BOARD_TAG = "att-board";

async function need(perm?: AttPerm) {
  const me = await requireMember("/portal/attendance");
  const ctx = await getAttContext(me);
  if (perm && !ctx.can(perm)) throw new Error("You don't have permission to do that.");
  return { me, ctx, sb: await createClient() };
}
const refresh = (sessions = false) => {
  if (sessions) updateTag(BOARD_TAG);
  revalidatePath("/portal/attendance", "layout");
};

// ------------------------------------------------------------------ time fixes

const SAVED = {
  running: "Saved. Write down what you did when you stop tracking.",
  saved: "Saved.",
  updated: "Your request is updated. Nobody was alerted again.",
  sent: "Sent for approval. You can still change it until it's decided.",
};

/** Start, end and description of one entry (new or existing) as a single request. att_save_entry() decides what it needs. */
export async function saveEntry(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, sb } = await need("use");
    const id = (k: string) => { const v = str(fd, k); return UUID.test(v) ? v : null; };
    const session = id("session");
    const request = id("request");
    const start = fromLocalInput(str(fd, "start"));
    const end = fromLocalInput(str(fd, "end"));
    if (!start) return { error: "Pick the day and the time you started." };
    // Optional meeting link for a new entry: "<event id>|<occurrence start ISO>".
    const [ev, occ] = str(fd, "meeting").split("|");
    const linked = !session && UUID.test(ev ?? "") && occ;
    const { data, error } = await sb.rpc("att_save_entry", {
      p_session: session, p_request: request, p_start: start, p_end: end, p_note: str(fd, "description"), p_reason: str(fd, "reason"),
      p_event: linked ? ev : null, p_occ: linked ? occ : null, p_photo: str(fd, "photo") || null,
    });
    if (error) return fail(error);
    const r = data as { state: keyof typeof SAVED; ping: boolean; quiet: boolean };
    if (r.ping) after(() => notifyFixRequested(me.id, session ? "change a time entry" : "add a time entry"));
    if (r.state === "saved") refresh(true);
    return { ok: true, message: r.state === "sent" && r.quiet ? `${SAVED.sent} Nobody was alerted.` : SAVED[r.state], savedAt: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

export async function decideFix(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    // Delete requests are decided by any mentor or Lead (checked in SQL), so only membership is needed here.
    const { sb } = await need();
    const id = str(fd, "id");
    const decision = str(fd, "decision");
    if (!UUID.test(id) || !["approve", "decline"].includes(decision)) return { error: "Unknown request." };
    const note = str(fd, "note").slice(0, 300) || null;
    if (decision === "decline" && !note) return { error: "Add a short note so they know why." };
    const { data, error } = await sb.rpc("att_decide_fix", {
      p_id: id, p_decision: decision, p_start: fromLocalInput(str(fd, "start")), p_end: fromLocalInput(str(fd, "end")), p_note: note, p_seen: str(fd, "seen") || null,
    });
    if (error) return fail(error);
    const { member_id: member, kind } = (data as { member_id?: string; kind?: string } | null) ?? {};
    if (member && kind !== "delete") after(() => notifyFixDecided(member, decision === "approve", note));
    refresh(decision === "approve");
    return { ok: true, message: decision === "approve" ? "Approved." : "Declined.", savedAt: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

/** Delete a time entry: your own right away; a student's (mentors and Leads) after a second mentor or Lead approves. */
export async function deleteEntry(id: string, reason: string | null): Promise<ActionState> {
  try {
    const { sb } = await need();
    if (!UUID.test(id)) return { error: "Unknown entry." };
    const { data, error } = await sb.rpc("att_delete_session", { p_id: id, p_reason: reason });
    if (error) return fail(error);
    refresh(true);
    return { ok: true, message: data === "requested" ? "Sent. Another mentor or Lead has to approve it." : "Deleted." };
  } catch (e) {
    return fail(e);
  }
}

export async function cancelFix(id: string): Promise<ActionState> {
  try {
    const { sb } = await need();
    const { error } = await sb.rpc("att_cancel_fix", { p_id: id });
    if (error) return fail(error);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------------ tracked hours

export async function reviewHours(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { sb } = await need("approve_hours");
    const id = str(fd, "id");
    const decision = str(fd, "decision");
    if (!UUID.test(id) || !["approve", "decline"].includes(decision)) return { error: "Unknown session." };
    const note = str(fd, "note").slice(0, 300) || null;
    const { data, error } = await sb.rpc("att_review_hours", { p_id: id, p_decision: decision, p_note: note, p_seen: str(fd, "seen") || null });
    if (error) return fail(error);
    const member = (data as { member_id?: string } | null)?.member_id;
    if (member) after(() => notifyHoursDecided(member, decision === "approve", note));
    refresh(decision === "approve");
    return { ok: true, message: decision === "approve" ? "Approved." : "Declined.", savedAt: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------------ away notices

export async function addAway(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, sb } = await need("use");
    const kind = str(fd, "kind");
    if (!["away", "late", "early", "online"].includes(kind)) return { error: "Pick what kind of notice." };
    const at = str(fd, "at");
    if ((kind === "late" || kind === "early") && !/^\d{2}:\d{2}$/.test(at)) return { error: kind === "late" ? "About what time will you get there?" : "About what time will you leave?" };
    const note = str(fd, "note").slice(0, 200) || null;
    const base = { member_id: me.id, kind, at_time: kind === "late" || kind === "early" ? at : null, note };
    let rows: Record<string, unknown>[];
    if (str(fd, "mode") === "days") {
      const from = str(fd, "from");
      const to = str(fd, "to") || from;
      if (!YMD.test(from) || !YMD.test(to) || to < from) return { error: "Pick the first and last day." };
      rows = [{ ...base, date_from: from, date_to: to }];
    } else {
      const picks = fd.getAll("occ").map(String).filter((v) => /^[0-9a-f-]{36}\|.+$/i.test(v));
      if (!picks.length) return { error: "Pick at least one meeting." };
      rows = picks.slice(0, 60).map((v) => {
        const [event_id, occurrence_start] = v.split("|");
        return { ...base, event_id, occurrence_start };
      });
    }
    const { error } = await sb.from("att_away").insert(rows);
    if (error) return fail(error);
    refresh();
    return { ok: true, message: rows.length === 1 ? "Saved. Mentors will see it on the meeting." : `Saved for ${rows.length} meetings.`, savedAt: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteAway(id: string): Promise<ActionState> {
  try {
    const { sb } = await need();
    if (!UUID.test(id)) return { error: "Unknown notice." };
    const { error } = await sb.from("att_away").delete().eq("id", id);
    if (error) return fail(error);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------------ my preferences

export async function savePin(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { sb } = await need("use");
    const clear = fd.get("clear") != null;
    const pin = str(fd, "pin");
    if (!clear && !/^\d{4}$/.test(pin)) return { error: "Use 4 digits." };
    if (!clear && pin !== str(fd, "pin2")) return { error: "The two PINs don't match." };
    const { error } = await sb.rpc("att_set_pin", { p_pin: clear ? null : pin });
    if (error) return fail(error);
    refresh();
    return { ok: true, message: clear ? "PIN removed." : "PIN saved. Use it at the kiosk after you find your name.", savedAt: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

export async function setHidden(hide: boolean): Promise<ActionState> {
  try {
    const { sb } = await need("use");
    const { error } = await sb.rpc("att_set_hidden", { p_hide: hide });
    if (error) return fail(error);
    refresh(true);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Auto check-in and auto check-out when I scan the kiosk. Used by My hours and the Settings app. */
export async function setAuto(autoIn: boolean, autoOut: boolean): Promise<ActionState> {
  try {
    const { sb } = await need("use");
    const { error } = await sb.rpc("att_set_auto", { p_in: autoIn, p_out: autoOut });
    if (error) return fail(error);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Team Admins only (checked in the database): my own time entry requests alert nobody. */
export async function setQuiet(on: boolean): Promise<ActionState> {
  try {
    const { sb } = await need();
    const { error } = await sb.rpc("att_set_quiet", { p_on: on });
    if (error) return fail(error);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function setAlerts(email: boolean, push: boolean): Promise<ActionState> {
  try {
    const { me, sb } = await need();
    const { error } = await sb.from("notification_prefs").upsert({ user_id: me.id, att_email: email, att_push: push }, { onConflict: "user_id" });
    if (error) return fail(error);
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------------ Lead session edits

export async function editSession(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { sb } = await need("edit_sessions");
    const id = str(fd, "id");
    if (!UUID.test(id)) return { error: "Unknown session." };
    const del = fd.get("delete") != null;
    if (del) {
      const { data, error } = await sb.rpc("att_delete_session", { p_id: id, p_reason: str(fd, "reason") });
      if (error) return fail(error);
      refresh(true);
      return { ok: true, message: data === "requested" ? "Sent. Another mentor or Lead has to approve deleting a student's entry." : "Deleted.", savedAt: Date.now() };
    }
    const { error } = await sb.rpc("att_edit_session", {
      p_id: id, p_start: fromLocalInput(str(fd, "start")), p_end: fromLocalInput(str(fd, "end")),
      p_excluded: fd.get("excluded") != null, p_reason: str(fd, "reason"), p_delete: del,
    });
    if (error) return fail(error);
    refresh(true);
    return { ok: true, message: del ? "Deleted." : "Saved.", savedAt: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

export async function addSession(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { sb } = await need("edit_sessions");
    const member = str(fd, "member");
    const start = fromLocalInput(str(fd, "start"));
    const end = fromLocalInput(str(fd, "end"));
    if (!UUID.test(member) || !start || !end) return { error: "Pick both times." };
    const { error } = await sb.rpc("att_add_session", { p_member: member, p_start: start, p_end: end, p_reason: str(fd, "reason") });
    if (error) return fail(error);
    refresh(true);
    return { ok: true, message: "Added.", savedAt: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------------ kiosks

export async function createKiosk(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { sb } = await need("run_kiosk");
    const name = str(fd, "name") || "Shop kiosk";
    const { data, error } = await sb.rpc("att_kiosk_create", { p_name: name });
    if (error) return fail(error);
    refresh();
    return { ok: true, code: (data as { pair_code: string }).pair_code, savedAt: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

export async function kioskAction(id: string, op: "repair" | "pause" | "resume" | "revoke" | "delete" | "mode", value?: string | null): Promise<ActionState> {
  try {
    const { sb } = await need("run_kiosk");
    if (!UUID.test(id)) return { error: "Unknown kiosk." };
    if (op === "repair") {
      const { data, error } = await sb.rpc("att_kiosk_repair", { p_id: id });
      if (error) return fail(error);
      refresh();
      return { ok: true, code: (data as { pair_code: string }).pair_code };
    }
    if (op === "mode" && !(value == null || ["off", "on", "pin"].includes(value))) return { error: "Unknown setting." };
    const q = sb.from("att_kiosks");
    const { error } =
      op === "delete" ? await q.delete().eq("id", id)
      : op === "revoke" ? await q.update({ revoked_at: new Date().toISOString() }).eq("id", id)
      : op === "mode" ? await q.update({ search_mode: value ?? null }).eq("id", id)
      : await q.update({ paused: op === "pause" }).eq("id", id);
    if (error) return fail(error);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function setStaffPin(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { sb } = await need("run_kiosk");
    const id = str(fd, "id");
    const clear = fd.get("clear") != null;
    const pin = str(fd, "pin");
    if (!UUID.test(id)) return { error: "Unknown kiosk." };
    if (!clear && !/^\d{4,8}$/.test(pin)) return { error: "Use 4 to 8 digits." };
    const { error } = await sb.rpc("att_kiosk_set_staff_pin", { p_id: id, p_pin: clear ? null : pin });
    if (error) return fail(error);
    refresh();
    return { ok: true, message: clear ? "Staff PIN removed." : "Staff PIN saved.", savedAt: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------------ settings

export async function saveSettings(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, sb } = await need("settings");
    const int = (k: string) => Number.parseInt(str(fd, k), 10);
    const mode = str(fd, "search_mode");
    const cats = fd.getAll("meeting_categories").map(String).filter((v) => UUID.test(v));
    const row = {
      student_kiosk_only: fd.get("student_kiosk_only") != null,
      online_rate: Number(str(fd, "online_rate")),
      auto_close_hours: int("auto_close_hours"),
      close_students: int("close_students"),
      close_adults: str(fd, "close_adults") === "off" ? null : int("close_adults"),
      fix_days: int("fix_days"),
      max_session_hours: int("max_session_hours"),
      auto_approve_minutes: int("auto_approve_minutes"),
      qr_seconds: int("qr_seconds"),
      search_mode: ["off", "on", "pin"].includes(mode) ? mode : "pin",
      search_needs_mentor: fd.get("search_needs_mentor") != null,
      meeting_categories: cats,
      checkin_before_minutes: int("checkin_before_minutes"),
      student_cutoff_minutes: int("student_cutoff_minutes"),
      track_photo: ["off", "optional", "required"].includes(str(fd, "track_photo")) ? str(fd, "track_photo") : "optional",
      hours_format: str(fd, "hours_format") === "hm" ? "hm" : "decimal",
      hours_decimals: Math.min(3, Math.max(0, int("hours_decimals") || 0)),
      auto_scan: fd.get("auto_scan") != null,
      auto_in_before: int("auto_in_before"),
      auto_in_after: int("auto_in_after"),
      auto_out_before: int("auto_out_before"),
      celebrate: ["fun", "medium", "minimal", "off"].includes(str(fd, "celebrate")) ? str(fd, "celebrate") : "fun",
      updated_by: me.id,
      updated_at: new Date().toISOString(),
    };
    if (Object.values(row).some((v) => typeof v === "number" && Number.isNaN(v))) return { error: "Fill in every number." };
    const { error } = await sb.from("att_settings").update(row).eq("id", true);
    if (error) return fail(error);
    updateTag(ATT_MEETINGS_TAG);
    after(() => syncMeetings().catch((e) => console.error("[attendance] meeting sync", e)));
    refresh(true);
    return { ok: true, message: "Saved.", savedAt: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

/** Add or change a season, or a leaderboard for set dates or one that repeats. `type` says which; `id` is set when changing one. */
export async function saveLeaderboard(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { sb } = await need("settings");
    const id = str(fd, "id");
    const type = str(fd, "type");
    const name = str(fd, "name").slice(0, 60);
    const starts = str(fd, "starts_on");
    const ends = str(fd, "ends_on");
    if (id && !UUID.test(id)) return { error: "Couldn't find that leaderboard." };
    if (!name || !YMD.test(starts)) return { error: "Give it a name and a start date." };
    if (ends && (!YMD.test(ends) || ends < starts)) return { error: "The end date must be after the start." };
    if (type === "dates" && !ends) return { error: "Give it an end date." };
    const row = { name, starts_on: starts, ends_on: ends || null };
    const unit = type === "season" || type === "dates" ? null : type === "week" || type === "month" ? type : str(fd, "unit");
    const every = unit === null ? null : type === "custom" ? Number(str(fd, "every")) : 1;
    if (unit !== null && !["day", "week", "month"].includes(unit)) return { error: "Pick how often it repeats." };
    if (every !== null && !(Number.isInteger(every) && every >= 1 && every <= 365)) return { error: "Repeat every 1 to 365 days, weeks or months." };
    const table = sb.from(type === "season" ? "att_seasons" : "att_boards");
    const values = type === "season" ? row : { ...row, every, unit };
    const { data, error } = id ? await table.update(values).eq("id", id).select("id") : await table.insert(values).select("id");
    if (error) return fail(error);
    if (!data?.length) return { error: "Couldn't find it. Someone may have deleted it." };
    refresh(true);
    return { ok: true, message: id ? "Saved." : "Added.", savedAt: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteBoard(id: string): Promise<ActionState> {
  try {
    const { sb } = await need("settings");
    const { error } = await sb.from("att_boards").delete().eq("id", id);
    if (error) return fail(error);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Show or hide a leaderboard on the Attendance home. `id` is "season" for the current season. */
export async function setOnHome(id: string, on: boolean): Promise<ActionState> {
  try {
    const { sb } = await need("settings");
    if (id !== "season" && !UUID.test(id)) return { error: "Couldn't find that leaderboard." };
    const { error } = id === "season"
      ? await sb.from("att_settings").update({ home_season: on }).eq("id", true)
      : await sb.from("att_boards").update({ on_home: on }).eq("id", id);
    if (error) return fail(error);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteSeason(id: string): Promise<ActionState> {
  try {
    const { sb } = await need("settings");
    const { error } = await sb.from("att_seasons").delete().eq("id", id);
    if (error) return fail(error);
    refresh(true);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
