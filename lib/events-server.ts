import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { requireMember, type Member } from "@/lib/auth";
import {
  CLAIM_COLS, DOC_COLS, ORDER_COLS, type EvtClaim, type EvtDoc, type EvtList, type EvtOrder, type EvtSlot,
  EVENT_COLS, SIGNUP_COLS, type Checkin, type EvtContext, type EvtEvent, type EvtPerm, type EvtType, type Media, type Role, type Shift, type Signup,
} from "@/lib/events";

export type SB = Awaited<ReturnType<typeof createClient>>;

export const getEvtContext = cache(async (me: Member): Promise<EvtContext> => {
  const sb = await createClient();
  const [{ data: perms }, { data: links }] = await Promise.all([
    sb.rpc("evt_my_perms"),
    sb.from("guardian_links").select("student_id").eq("parent_id", me.id),
  ]);
  const set = new Set<EvtPerm>(((perms as string[] | null) ?? []) as EvtPerm[]);
  let students: { id: string; name: string }[] = [];
  const ids = (links ?? []).map((l) => l.student_id as string);
  if (ids.length) {
    const { data } = await sb.from("profiles").select("id, full_name, username").in("id", ids);
    students = (data ?? []).map((p) => ({ id: p.id as string, name: (p.full_name as string) || (p.username as string) }));
  }
  return { me, perms: set, can: (p) => set.has(p), students };
});

/** Signed-in member + Team Events context. With `perm`, people without any of them go to Team Events home. */
export async function requireEvt(path: string, perm?: EvtPerm | EvtPerm[]) {
  const me = await requireMember(path);
  const ctx = await getEvtContext(me);
  if (!ctx.can("use") && !ctx.students.length) redirect("/portal");
  const need = perm == null ? [] : Array.isArray(perm) ? perm : [perm];
  if (need.length && !need.some((p) => ctx.can(p))) redirect("/portal/events");
  return ctx;
}

export async function getTypes(sb: SB): Promise<EvtType[]> {
  const { data } = await sb.from("evt_types").select("*").order("sort");
  return (data ?? []) as EvtType[];
}

export interface EvtSettings {
  waitlist_cutoff_hours: number; short_shift_days: number; wrapup_reminder_days: number;
  checkin_default: "list" | "qr"; noshow_visibility: "staff" | "everyone"; pitch_alerts: boolean;
}
export async function getEvtSettings(sb: SB): Promise<EvtSettings> {
  const { data } = await sb.from("evt_settings").select("*").maybeSingle();
  const d = (data ?? {}) as Partial<EvtSettings>;
  return {
    waitlist_cutoff_hours: Number(d.waitlist_cutoff_hours ?? 24),
    short_shift_days: Number(d.short_shift_days ?? 3),
    wrapup_reminder_days: Number(d.wrapup_reminder_days ?? 2),
    checkin_default: d.checkin_default === "qr" ? "qr" : "list",
    noshow_visibility: d.noshow_visibility === "everyone" ? "everyone" : "staff",
    pitch_alerts: d.pitch_alerts ?? true,
  };
}

export interface EventBundle {
  event: EvtEvent;
  type: EvtType | null;
  shifts: Shift[];
  roles: Role[];
  signups: Signup[];
  organizers: string[];
  checkins: Checkin[];
  media: Media[];
  manages: boolean;
  names: Record<string, string>;
  lists: EvtList[];
  slots: EvtSlot[];
  claims: EvtClaim[];
  /** Orders the viewer can see: their own, and every order on slots they run. */
  orders: EvtOrder[];
  docs: EvtDoc[];
  docPeople: Record<string, string[]>;
}

/** Everything on one event page, read with the viewer's own rights (RLS). Null when they can't see it. */
export async function loadEvent(id: string, me: Member): Promise<EventBundle | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const sb = await createClient();
  const { data: ev } = await sb.from("evt_events").select(EVENT_COLS).eq("id", id).maybeSingle();
  if (!ev) return null;
  const event = ev as unknown as EvtEvent;
  const [types, sh, ro, su, org, ch, md, mg, li, sl, cl, od, dc] = await Promise.all([
    getTypes(sb),
    sb.from("evt_shifts").select("*").eq("event_id", id).order("starts_at").order("sort"),
    sb.from("evt_roles").select("*").eq("event_id", id).order("sort"),
    sb.from("evt_signups").select(SIGNUP_COLS).eq("event_id", id).order("created_at"),
    sb.from("evt_organizers").select("member_id").eq("event_id", id),
    sb.from("evt_checkins").select("*").eq("event_id", id),
    sb.from("evt_media").select("*").eq("event_id", id).order("created_at", { ascending: false }),
    sb.rpc("evt_manages", { e: id }),
    sb.from("evt_lists").select("*").eq("event_id", id).order("sort").order("created_at"),
    sb.from("evt_slots").select("*").eq("event_id", id).order("sort"),
    sb.from("evt_claims").select(CLAIM_COLS).eq("event_id", id).order("created_at"),
    sb.from("evt_orders").select(ORDER_COLS).eq("event_id", id).order("created_at"),
    sb.from("evt_docs").select(DOC_COLS).eq("event_id", id).order("sort").order("created_at"),
  ]);
  const docs = (dc.data ?? []) as EvtDoc[];
  const pick = docs.filter((d) => d.audience === "select").map((d) => d.id);
  const { data: dp } = pick.length ? await sb.from("evt_doc_people").select("doc_id, member_id").in("doc_id", pick) : { data: [] };
  const docPeople: Record<string, string[]> = {};
  for (const r of dp ?? []) (docPeople[r.doc_id as string] ??= []).push(r.member_id as string);
  const claims = (cl.data ?? []) as EvtClaim[];
  const orders = (od.data ?? []) as EvtOrder[];
  const signups = (su.data ?? []) as Signup[];
  const organizers = (org.data ?? []).map((o) => o.member_id as string);
  const checkins = (ch.data ?? []) as Checkin[];
  const names = await peopleNames(sb, [
    ...signups.map((s) => s.member_id), ...organizers, ...checkins.map((c) => c.member_id), event.pitched_by, event.created_by, me.id,
    ...claims.map((c) => c.member_id), ...orders.map((o) => o.member_id),
  ]);
  return {
    event,
    type: types.find((t) => t.key === event.type_key) ?? null,
    shifts: (sh.data ?? []) as Shift[],
    roles: (ro.data ?? []) as Role[],
    signups,
    organizers,
    checkins,
    media: (md.data ?? []) as Media[],
    manages: mg.data === true,
    names,
    lists: (li.data ?? []) as EvtList[],
    slots: (sl.data ?? []) as EvtSlot[],
    claims,
    orders,
    docs,
    docPeople,
  };
}

export async function peopleNames(sb: SB, ids: (string | null | undefined)[]): Promise<Record<string, string>> {
  const unique = Array.from(new Set(ids.filter(Boolean) as string[]));
  if (!unique.length) return {};
  const out: Record<string, string> = {};
  for (let i = 0; i < unique.length; i += 150) {
    const { data } = await sb.from("profiles").select("id, full_name, username").in("id", unique.slice(i, i + 150));
    for (const p of data ?? []) out[p.id as string] = (p.full_name as string) || (p.username as string);
  }
  return out;
}

/** People without media consent in Profile (organizers and staff only; read with the service role). */
export async function noMediaConsent(ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const admin = createAdminClient();
  const { data } = await admin.from("profile_consents").select("user_id, media_consent").in("user_id", ids);
  const yes = new Set((data ?? []).filter((r) => r.media_consent === true).map((r) => r.user_id as string));
  return new Set(ids.filter((i) => !yes.has(i)));
}

/** Member search list for organizer pickers (active members). */
export async function activeMembers(sb: SB): Promise<{ id: string; name: string; role: string }[]> {
  const { data } = await sb.from("profiles").select("id, full_name, username, role").eq("status", "active").order("full_name");
  return (data ?? []).map((p) => ({ id: p.id as string, name: (p.full_name as string) || (p.username as string), role: p.role as string }));
}

/** Things waiting on this person in Team Events (for the tile badge and the home page). */
export async function needsMe(ctx: EvtContext): Promise<{ parentOks: number; reflections: number; pitches: number; wrapups: number; orders: number }> {
  const sb = await createClient();
  const [po, refl, pit, wr] = await Promise.all([
    ctx.students.length
      ? sb.from("evt_signups").select("id", { count: "exact", head: true }).in("member_id", ctx.students.map((s) => s.id)).eq("parent_ok", "pending").neq("status", "dropped")
      : Promise.resolve({ count: 0 }),
    reflectionsDue(sb, ctx.me.id),
    ctx.can("approve_pitches") ? sb.from("evt_events").select("id", { count: "exact", head: true }).eq("status", "pitch") : Promise.resolve({ count: 0 }),
    wrapupsDue(sb, ctx.me.id),
  ]);
  const orders = ctx.can("use") ? (await ordersDue(ctx.me.id)).length : 0;
  return { parentOks: po.count ?? 0, reflections: refl, pitches: pit.count ?? 0, wrapups: wr, orders };
}

async function reflectionsDue(sb: SB, uid: string): Promise<number> {
  const { data: ch } = await sb.from("evt_checkins").select("event_id").eq("member_id", uid);
  const ids = (ch ?? []).map((c) => c.event_id as string);
  if (!ids.length) return 0;
  const [{ data: evs }, { data: mine }] = await Promise.all([
    sb.from("evt_events").select("id").in("id", ids).eq("reflection_required", true).in("status", ["closed", "done", "open"]),
    sb.from("evt_reflections").select("event_id").eq("member_id", uid).in("event_id", ids),
  ]);
  const done = new Set((mine ?? []).map((r) => r.event_id as string));
  return (evs ?? []).filter((e) => !done.has(e.id as string)).length;
}

async function wrapupsDue(sb: SB, uid: string): Promise<number> {
  const { data: org } = await sb.from("evt_organizers").select("event_id").eq("member_id", uid);
  const ids = (org ?? []).map((o) => o.event_id as string);
  if (!ids.length) return 0;
  const { count } = await sb.from("evt_events").select("id", { count: "exact", head: true })
    .in("id", ids).in("status", ["open", "closed"]).lt("ends_at", new Date().toISOString());
  return count ?? 0;
}

export interface OrderDue { slot_id: string; event_id: string; event_title: string; label: string; close_at: string | null; note: string | null }

/**
 * Food orders open right now for events this person is going to (or organizes)
 * that they haven't put an order in for. Shown on the portal home screen.
 */
export const ordersDue = cache(async (uid: string): Promise<OrderDue[]> => {
  const sb = await createClient();
  const nowIso = new Date().toISOString();
  const { data: slots } = await sb.from("evt_slots").select("id, event_id, label, orders_open_at, orders_close_at, orders_note")
    .eq("take_orders", true).lte("orders_open_at", nowIso).or(`orders_close_at.is.null,orders_close_at.gt.${nowIso}`).limit(50);
  if (!slots?.length) return [];
  const eventIds = Array.from(new Set(slots.map((s) => s.event_id as string)));
  const [{ data: evs }, { data: going }, { data: org }, { data: mine }] = await Promise.all([
    sb.from("evt_events").select("id, title, status").in("id", eventIds).in("status", ["open", "closed"]),
    sb.from("evt_signups").select("event_id").eq("member_id", uid).eq("status", "going").in("event_id", eventIds),
    sb.from("evt_organizers").select("event_id").eq("member_id", uid).in("event_id", eventIds),
    sb.from("evt_orders").select("slot_id").eq("member_id", uid).in("slot_id", slots.map((s) => s.id as string)),
  ]);
  const mineSet = new Set((mine ?? []).map((o) => o.slot_id as string));
  const inSet = new Set([...(going ?? []), ...(org ?? [])].map((x) => x.event_id as string));
  const title = new Map((evs ?? []).map((e) => [e.id as string, e.title as string]));
  return slots
    .filter((s) => title.has(s.event_id as string) && inSet.has(s.event_id as string) && !mineSet.has(s.id as string))
    .map((s) => ({
      slot_id: s.id as string, event_id: s.event_id as string, event_title: title.get(s.event_id as string)!, label: s.label as string,
      close_at: (s.orders_close_at as string | null) ?? null, note: (s.orders_note as string | null) ?? null,
    }));
});
