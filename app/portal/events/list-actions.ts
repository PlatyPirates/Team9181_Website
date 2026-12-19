"use server";
// Team Events sign-up lists: organizer setup, claims, food orders.
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { requireMember } from "@/lib/auth";
import { atLabel } from "@/lib/events";
import { crewOf, notifyEvt } from "@/lib/events-notify";
import type { ActionState } from "./actions";

const UUID = /^[0-9a-f-]{36}$/i;
const err = (e: unknown): ActionState => ({
  error: (e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : "Couldn't save.").replace(/^.*?ERROR:\s*/, ""),
});

async function base() {
  await requireMember("/portal/events");
  return { sb: await createClient(), admin: createAdminClient() };
}
async function manages(sb: Awaited<ReturnType<typeof createClient>>, id: string) {
  const { data } = await sb.rpc("evt_manages", { e: id });
  return data === true;
}
function refresh(id?: string) {
  if (id) revalidatePath(`/portal/events/${id}`);
  revalidatePath("/portal/events", "layout");
  revalidatePath("/portal");
}

export interface SlotIn { id?: string; label: string; about: string; need: string; take_orders: boolean }
export interface ListIn { id?: string; title: string; about: string; guests: boolean; opens_at: string | null; closes_at: string | null; note_required: boolean; note_prompt: string; slots: SlotIn[] }

/** Organizer: create or update one list and its slots. Removed slots lose their sign-ups. */
export async function saveList(eventId: string, list: ListIn): Promise<ActionState> {
  try {
    const { sb, admin } = await base();
    if (!UUID.test(eventId) || !(await manages(sb, eventId))) return { error: "Only the organizers can change sign-up lists." };
    const title = list.title.trim().slice(0, 100);
    if (!title) return { error: "Give the list a name, like \"Food\" or \"Games\"." };
    const slots = list.slots.filter((s) => s.label.trim());
    if (!slots.length) return { error: "Add at least one thing to sign up for." };
    let listId = list.id && UUID.test(list.id) ? list.id : null;
    const iso = (x: string | null) => (x && !Number.isNaN(Date.parse(x)) ? new Date(x).toISOString() : null);
    const opens = iso(list.opens_at);
    const closes = iso(list.closes_at);
    if (opens && closes && Date.parse(closes) <= Date.parse(opens)) return { error: "The list closes before it opens." };
    const row = { event_id: eventId, title, about: list.about.trim().slice(0, 1000) || null, guests: !!list.guests, opens_at: opens, closes_at: closes,
      note_required: !!list.note_required, note_prompt: (list.note_prompt ?? "").trim().slice(0, 120) || null };
    if (listId) {
      const { error } = await admin.from("evt_lists").update(row).eq("id", listId).eq("event_id", eventId);
      if (error) return { error: error.message };
    } else {
      const { count } = await admin.from("evt_lists").select("id", { count: "exact", head: true }).eq("event_id", eventId);
      const { data, error } = await admin.from("evt_lists").insert({ ...row, sort: count ?? 0 }).select("id").single();
      if (error || !data) return { error: error?.message ?? "Couldn't save." };
      listId = data.id as string;
    }
    const { data: old } = await admin.from("evt_slots").select("id").eq("list_id", listId);
    const keep = new Set(slots.map((s) => s.id).filter((x): x is string => !!x && UUID.test(x)));
    const gone = (old ?? []).map((o) => o.id as string).filter((x) => !keep.has(x));
    if (gone.length) await admin.from("evt_slots").delete().in("id", gone);
    for (const [i, s] of slots.entries()) {
      const n = Number(s.need);
      const r = {
        list_id: listId, event_id: eventId, label: s.label.trim().slice(0, 120), about: s.about.trim().slice(0, 500) || null,
        need: s.need.trim() && n >= 1 ? Math.min(1000, Math.round(n)) : null, take_orders: !!s.take_orders, sort: i,
      };
      const { error } = s.id && keep.has(s.id)
        ? await admin.from("evt_slots").update(r).eq("id", s.id).eq("list_id", listId)
        : await admin.from("evt_slots").insert(r);
      if (error) return { error: error.message };
    }
    refresh(eventId);
    return { ok: true, id: listId, message: "Saved" };
  } catch (e) {
    return err(e);
  }
}

export async function deleteList(eventId: string, listId: string): Promise<ActionState> {
  try {
    const { sb, admin } = await base();
    if (!UUID.test(eventId) || !UUID.test(listId) || !(await manages(sb, eventId))) return { error: "Only the organizers can remove a list." };
    await admin.from("evt_lists").delete().eq("id", listId).eq("event_id", eventId);
    refresh(eventId);
    return { ok: true, message: "List removed." };
  } catch (e) {
    return err(e);
  }
}

/** Organizer: the guest link token (made on first use; `reset` makes a new one so the old link stops working). */
export async function guestLink(eventId: string, reset = false): Promise<ActionState & { token?: string }> {
  try {
    const { sb, admin } = await base();
    if (!UUID.test(eventId) || !(await manages(sb, eventId))) return { error: "Only the organizers can share the guest link." };
    const { data } = await admin.from("evt_events").select("guest_token").eq("id", eventId).maybeSingle();
    let token = (data?.guest_token as string | null) ?? null;
    if (!token || reset) {
      token = randomBytes(18).toString("base64url");
      const { error } = await admin.from("evt_events").update({ guest_token: token }).eq("id", eventId);
      if (error) return { error: error.message };
    }
    refresh(eventId);
    return { ok: true, token, message: reset ? "New link made. The old one no longer works." : undefined };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------
export async function claimSlot(eventId: string, slotId: string, qty: number, note: string): Promise<ActionState> {
  try {
    const { sb } = await base();
    if (!UUID.test(slotId)) return { error: "Unknown slot." };
    const { error } = await sb.rpc("evt_claim", { p_slot: slotId, p_qty: Math.round(qty) || 1, p_note: note.slice(0, 300) });
    if (error) return err(error);
    refresh(eventId);
    return { ok: true, message: "You're signed up for it." };
  } catch (e) {
    return err(e);
  }
}

export async function unclaimSlot(eventId: string, claimId: string): Promise<ActionState> {
  try {
    const { sb } = await base();
    const { error } = await sb.rpc("evt_unclaim", { p_claim: claimId });
    if (error) return err(error);
    refresh(eventId);
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

/** Slot owner: set when orders open and close (Central time from the form, sent as ISO). */
export async function setOrderWindow(eventId: string, slotId: string, openIso: string | null, closeIso: string | null, note: string): Promise<ActionState> {
  try {
    const { sb, admin } = await base();
    if (!UUID.test(slotId)) return { error: "Unknown slot." };
    const okIso = (x: string | null) => (x && !Number.isNaN(Date.parse(x)) ? new Date(x).toISOString() : null);
    const open = okIso(openIso);
    const close = okIso(closeIso);
    if (closeIso && !close) return { error: "Check the closing time." };
    const { error } = await sb.rpc("evt_set_orders", { p_slot: slotId, p_open: open, p_close: close, p_note: note.slice(0, 1000) });
    if (error) return err(error);
    // Opening right now: tell the crew. Later openings are announced by the background job.
    if (open && Date.parse(open) <= Date.now()) {
      const { data: s } = await admin.from("evt_slots").update({ orders_notified_at: new Date().toISOString() }).eq("id", slotId).select("label, orders_close_at").single();
      const { data: ev } = await admin.from("evt_events").select("title").eq("id", eventId).maybeSingle();
      if (s && ev) {
        after(async () => notifyEvt(await crewOf(eventId), {
          title: `Orders open: ${ev.title}`,
          message: `Put in your order for "${s.label}"${s.orders_close_at ? ` by ${atLabel(s.orders_close_at as string)}` : ""}.`,
          path: `/portal/events/${eventId}#lists`,
        }));
      }
    }
    refresh(eventId);
    return { ok: true, message: !open ? "Orders closed." : Date.parse(open) <= Date.now() ? "Orders are open. We told everyone going." : "Saved. We'll tell everyone when orders open." };
  } catch (e) {
    return err(e);
  }
}

export async function placeOrder(eventId: string, slotId: string, body: string): Promise<ActionState> {
  try {
    const { sb } = await base();
    if (!UUID.test(slotId)) return { error: "Unknown slot." };
    const { error } = await sb.rpc("evt_order", { p_slot: slotId, p_body: body.slice(0, 1000) });
    if (error) return err(error);
    refresh(eventId);
    return { ok: true, message: "Order saved" };
  } catch (e) {
    return err(e);
  }
}

export async function deleteOrder(eventId: string, orderId: string): Promise<ActionState> {
  try {
    const { sb } = await base();
    const { error } = await sb.rpc("evt_order_delete", { p_order: orderId });
    if (error) return err(error);
    refresh(eventId);
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}
