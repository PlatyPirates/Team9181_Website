"use server";
import { after } from "next/server";
import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { dropAppFile, dropAppFiles, mayRemove } from "@/lib/app-files";
import { requireMember } from "@/lib/auth";
import { getPurContext } from "@/lib/purchases-server";
import { parseAmount } from "@/lib/finance";
import type { PricePoint, PurPerm } from "@/lib/purchases";
import { GIFT_SPONSORS_TAG } from "@/lib/gift-sponsors";
import { notifyApprovers, notifyOrderers, notifyProblem, notifyRequester, notifySponsorReviewers } from "@/lib/purchases-notify";

export type ActionState = { error?: string; ok?: boolean; savedAt?: number; message?: string; id?: string };

const UUID = /^[0-9a-f-]{36}$/i;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const str = (fd: FormData, k: string, max = 2000) => String(fd.get(k) ?? "").trim().slice(0, max);
const uuidOrNull = (v: string | null | undefined) => (v && UUID.test(v) ? v : null);
const ymdOrNull = (v: string | null | undefined) => (v && YMD.test(v) ? v : null);
const amt = (v: string | null | undefined) => {
  const n = parseAmount(v ?? "");
  return n != null && n >= 0 ? Math.round(n * 100) / 100 : null;
};
const err = (e: unknown, fallback = "Couldn't save.") => ({
  error: (e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : fallback)
    .replace(/^.*?ERROR:\s*/, ""),
});

async function need(...perms: PurPerm[]) {
  const me = await requireMember("/portal/purchases");
  const ctx = await getPurContext(me);
  if (perms.length && !perms.some((p) => ctx.can(p))) throw new Error("You don't have permission to do that.");
  return { me, ctx, sb: await createClient() };
}

function refresh() {
  revalidatePath("/portal/purchases", "layout");
  revalidatePath("/portal/finances", "layout");
}

async function statusOf(sb: Awaited<ReturnType<typeof createClient>>, id: string) {
  const { data } = await sb.from("pur_requests").select("status, review_pending, overrun_pending, pays").eq("id", id).maybeSingle();
  return data as { status: string; review_pending: boolean; overrun_pending: boolean; pays: string } | null;
}

// ---------------------------------------------------------------- price history

/** Past prices for a part number or a similar item name (request form hints). */
export async function lookupPrices(part: string, name: string, exclude: string | null): Promise<PricePoint[]> {
  await requireMember("/portal/purchases");
  const sb = await createClient();
  const { data } = await sb.rpc("pur_price_lookup", {
    p_part: part.trim().slice(0, 80) || null, p_name: name.trim().slice(0, 200) || null,
    p_exclude: uuidOrNull(exclude), p_limit: 40,
  });
  return ((data ?? []) as PricePoint[]).map((p) => ({ ...p, unit_price: Number(p.unit_price), qty: Number(p.qty) }));
}

// ---------------------------------------------------------------- requests

interface LineIn { id?: string; name: string; part_no?: string; url?: string; qty: string | number; unit_price: string | number; inventory_item_id?: string | null }

/** Create or update a request (draft or waiting), its lines, then optionally submit it. */
export async function saveRequest(id: string | null, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, ctx, sb } = await need();
    const intent = str(fd, "intent") === "submit" ? "submit" : "save";
    const title = str(fd, "title", 160);
    if (!title) return { error: "Give it a short title." };

    let vendorId = uuidOrNull(str(fd, "vendor_id"));
    const newVendor = str(fd, "vendor_name", 120);
    if (!vendorId && newVendor) {
      const existing = ctx.vendors.find((v) => v.name.toLowerCase() === newVendor.toLowerCase());
      if (existing) vendorId = existing.id;
      else {
        const site = str(fd, "vendor_site", 200);
        const { data, error } = await sb.from("pur_vendors").insert({ name: newVendor, website: site || null, created_by: me.id }).select("id").single();
        if (error) return { error: error.message };
        vendorId = data.id as string;
      }
    }

    let lines: LineIn[] = [];
    try { lines = JSON.parse(str(fd, "lines", 200000) || "[]"); } catch { return { error: "Couldn't read the items." }; }
    const clean = lines
      .map((l, i) => ({
        id: uuidOrNull(l.id ?? null), sort: i * 10, name: String(l.name ?? "").trim().slice(0, 200),
        part_no: String(l.part_no ?? "").trim().slice(0, 80) || null,
        url: String(l.url ?? "").trim().slice(0, 1000) || null,
        qty: Number(String(l.qty).replace(/,/g, "")), unit_price: amt(String(l.unit_price)),
        inventory_item_id: uuidOrNull(l.inventory_item_id),
      }))
      .filter((l) => l.name);
    for (const l of clean) {
      if (!Number.isFinite(l.qty) || l.qty <= 0) return { error: `Check the quantity for “${l.name}”.` };
      if (l.unit_price == null) return { error: `Check the price for “${l.name}”.` };
      if (l.url && !/^https?:\/\//i.test(l.url)) l.url = `https://${l.url}`;
    }

    const who = str(fd, "pays");
    const gift = who === "gift";
    const pays = gift || who === "person" ? "person" : "team";

    // Subscription / renewal details (0039). Approval turns them into a Finances subscription.
    const recurring = (["subscription", "renewal"] as const).find((k) => k === str(fd, "recurring")) ?? "none";
    let sub = {};
    if (recurring !== "none") {
      const preset = str(fd, "sub_cycle_months");
      const cycle = preset === "custom" ? Number(str(fd, "sub_cycle_custom")) : Number(preset);
      if (!Number.isInteger(cycle) || cycle < 1 || cycle > 120) return { error: "Pick how often it bills or renews (1 to 120 months)." };
      const remind = Number(str(fd, "sub_remind_days"));
      let manage = str(fd, "sub_manage_url", 500);
      if (manage && !/^https?:\/\//i.test(manage)) manage = `https://${manage}`;
      const account = str(fd, "sub_account", 200) || null;
      if (account && /password|passwd/i.test(account)) return { error: "Please don't put passwords in the request. Just say which account it's under." };
      sub = {
        sub_cycle_months: cycle,
        sub_next_due: ymdOrNull(str(fd, "sub_next_due")),
        sub_auto_renew: fd.get("sub_auto_renew") === "on",
        sub_owner: uuidOrNull(str(fd, "sub_owner")),
        sub_remind_days: Number.isInteger(remind) && remind >= 0 && remind <= 180 ? remind : 14,
        sub_account: account,
        sub_manage_url: manage || null,
        sub_renews: uuidOrNull(str(fd, "sub_renews")),
      };
    }

    // Gifted subscription: approval only when the team takes it on, or it renews one the team already has.
    const giftCovers = gift && recurring !== "none" && str(fd, "gift_next") === "me" && !uuidOrNull(str(fd, "sub_renews"));
    const freeGift = gift && (recurring === "none" || giftCovers);

    const row = {
      title,
      vendor_id: vendorId,
      category_id: uuidOrNull(str(fd, "category_id")),
      fund_id: gift ? null : uuidOrNull(str(fd, "fund_id")),
      subteam: str(fd, "subteam", 60) || null,
      priority: ["low", "normal", "high", "urgent"].includes(str(fd, "priority")) ? str(fd, "priority") : null,
      needed_by: ymdOrNull(str(fd, "needed_by")),
      reason: str(fd, "reason", 2000) || null,
      pays,
      gift,
      gift_covers: giftCovers,
      check_in: pays === "person" && fd.get("check_in") === "on",
      emergency: fd.get("emergency") === "on",
      est_shipping: amt(str(fd, "est_shipping")) ?? 0,
      est_tax: amt(str(fd, "est_tax")) ?? 0,
      actual_total: pays === "person" ? amt(str(fd, "actual_total")) : null,
      purchased_on: pays === "person" ? ymdOrNull(str(fd, "purchased_on")) : null,
      recurring,
      ...sub,
    };

    let rid = id;
    if (!rid) {
      const { data, error } = await sb.from("pur_requests").insert({ ...row, requested_by: me.id }).select("id").single();
      if (error) return { error: error.message };
      rid = data.id as string;
    } else {
      const { error } = await sb.from("pur_requests").update(row).eq("id", rid);
      if (error) return { error: error.message };
    }

    // Lines: update the ones kept, add new, remove the rest.
    const { data: existing } = await sb.from("pur_lines").select("id").eq("request_id", rid);
    const keep = new Set(clean.map((l) => l.id).filter(Boolean) as string[]);
    const gone = (existing ?? []).map((e) => e.id as string).filter((x) => !keep.has(x));
    if (gone.length) {
      const { error } = await sb.from("pur_lines").delete().in("id", gone);
      if (error) return { error: error.message, id: rid };
    }
    for (const l of clean) {
      const data = { name: l.name, part_no: l.part_no, url: l.url, qty: l.qty, unit_price: l.unit_price, sort: l.sort, inventory_item_id: l.inventory_item_id };
      const { error } = l.id
        ? await sb.from("pur_lines").update(data).eq("id", l.id).eq("request_id", rid)
        : await sb.from("pur_lines").insert({ ...data, request_id: rid });
      if (error) return { error: error.message, id: rid };
    }

    const now = await statusOf(sb, rid);
    // Switching a waiting request to a gift submits it again, since a gift needs no approval.
    if (intent === "submit" && (now?.status === "draft" || (freeGift && now?.status === "submitted"))) {
      const { data: st, error } = await sb.rpc("pur_submit", { p_id: rid });
      if (error) return { ...err(error), id: rid, ok: false, message: "Saved as a draft." };
      const finalId = rid;
      after(() => (st === "approved" ? notifyApprovers(finalId, "emergency") : notifyApprovers(finalId, "new")));
      if (st === "approved" && pays === "team") after(() => notifyOrderers(finalId));
    }
    refresh();
    return { ok: true, id: rid, savedAt: Date.now(), message: intent === "submit" ? "Submitted" : "Saved" };
  } catch (e) {
    return err(e);
  }
}

export async function submitDraft(id: string): Promise<ActionState> {
  try {
    const { sb } = await need();
    const { data: st, error } = await sb.rpc("pur_submit", { p_id: id });
    if (error) return err(error);
    after(() => notifyApprovers(id, st === "approved" ? "emergency" : "new"));
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function decide(id: string, decision: "approve" | "decline" | "send_back" | "overrun_ok" | "reviewed", note: string,
  categoryId?: string | null, fundId?: string | null): Promise<ActionState> {
  try {
    const { sb } = await need();
    const before = await statusOf(sb, id);
    const fund = fundId === "general" ? { p_clear_fund: true } : { p_fund: uuidOrNull(fundId) };
    const { data: st, error } = await sb.rpc("pur_decide", {
      p_id: id, p_decision: decision, p_note: note.trim().slice(0, 1000) || null, p_category: uuidOrNull(categoryId), ...fund,
    });
    if (error) return err(error);
    const n = note.trim() || null;
    if (decision === "decline") after(() => notifyRequester(id, "declined", n));
    else if (decision === "send_back") after(() => notifyRequester(id, "sent_back", n));
    else if (before?.status === "submitted" && st === "approved") {
      after(() => notifyRequester(id, "approved", n));
      if (before.pays === "team") after(() => notifyOrderers(id));
    } else if (before?.status === "submitted" && st === "submitted") after(() => notifyApprovers(id, "second"));
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function cancelRequest(id: string, note: string): Promise<ActionState> {
  try {
    const { sb } = await need();
    const { error } = await sb.rpc("pur_cancel", { p_id: id, p_note: note.trim().slice(0, 1000) || null });
    if (error) return err(error);
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function deleteDraft(id: string): Promise<ActionState> {
  try {
    const { sb } = await need();
    const { error } = await sb.rpc("pur_delete_draft", { p_id: id });
    if (error) return err(error);
    await dropAppFiles("purchases", `requests/${id}`).catch(() => undefined);
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

/** Approvers / order placers fix the category, fund or sub-team on an open request. */
export async function reclassify(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { sb } = await need("order", "approve", "approve_big");
    const fund = str(fd, "fund_id");
    const { error } = await sb.from("pur_requests").update({
      category_id: uuidOrNull(str(fd, "category_id")),
      fund_id: fund === "general" ? null : uuidOrNull(fund),
      subteam: str(fd, "subteam", 60) || null,
    }).eq("id", id);
    if (error) return err(error);
    refresh();
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return err(e);
  }
}

/** Out of pocket, after approval: the buyer adds the receipt total and date. */
export async function saveReceiptTotal(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { sb } = await need();
    const total = amt(str(fd, "actual_total"));
    if (total == null || total <= 0) return { error: "Enter the receipt total." };
    const { error } = await sb.from("pur_requests").update({ actual_total: total, purchased_on: ymdOrNull(str(fd, "purchased_on")) }).eq("id", id);
    if (error) return err(error);
    const st = await statusOf(sb, id);
    if (st?.overrun_pending) after(() => notifyApprovers(id, "overrun"));
    refresh();
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------- orders

export async function recordOrder(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { sb } = await need("order");
    const ids = fd.getAll("request_ids").map(String).filter((x) => UUID.test(x));
    if (!ids.length) return { error: "Tick at least one request." };
    const { data: orderId, error } = await sb.rpc("pur_record_order", {
      p_requests: ids,
      p_method: uuidOrNull(str(fd, "method_id")),
      p_placed_on: ymdOrNull(str(fd, "placed_on")),
      p_order_no: str(fd, "order_no", 80),
      p_po_no: str(fd, "po_no", 80),
      p_subtotal: amt(str(fd, "subtotal")) ?? 0,
      p_shipping: amt(str(fd, "shipping")) ?? 0,
      p_tax: amt(str(fd, "tax")) ?? 0,
      p_discount: amt(str(fd, "discount")) ?? 0,
      p_tracking: str(fd, "tracking_url", 1000) || null,
      p_expected: ymdOrNull(str(fd, "expected_on")),
      p_notes: str(fd, "notes", 1000) || null,
    });
    if (error) return err(error);
    for (const id of ids) {
      after(() => notifyRequester(id, "ordered"));
      after(async () => { const s = await statusOf(await createClient(), id); if (s?.overrun_pending) await notifyApprovers(id, "overrun"); });
    }
    refresh();
    return { ok: true, id: orderId as string, savedAt: Date.now(), message: "Order recorded" };
  } catch (e) {
    return err(e);
  }
}

export async function updateOrder(orderId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { sb } = await need("order");
    const { error } = await sb.from("pur_orders").update({
      order_no: str(fd, "order_no", 80) || null,
      po_no: str(fd, "po_no", 80) || null,
      placed_on: ymdOrNull(str(fd, "placed_on")) ?? undefined,
      subtotal: amt(str(fd, "subtotal")) ?? 0,
      shipping: amt(str(fd, "shipping")) ?? 0,
      tax: amt(str(fd, "tax")) ?? 0,
      discount: amt(str(fd, "discount")) ?? 0,
      tracking_url: str(fd, "tracking_url", 1000) || null,
      expected_on: ymdOrNull(str(fd, "expected_on")),
      notes: str(fd, "notes", 1000) || null,
    }).eq("id", orderId);
    if (error) return err(error);
    refresh();
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------- receiving

export async function receiveLine(lineId: string, qty: number, condition: string, note: string): Promise<ActionState> {
  try {
    const { sb } = await need("receive");
    const { data: line } = await sb.from("pur_lines").select("request_id, name").eq("id", lineId).maybeSingle();
    const { data: st, error } = await sb.rpc("pur_receive", { p_line: lineId, p_qty: qty, p_condition: condition, p_note: note || null });
    if (error) return err(error);
    if (line && condition !== "good") after(() => notifyProblem(line.request_id as string, line.name as string, condition));
    if (line && st === "received") after(() => notifyRequester(line.request_id as string, "received"));
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function receiveAll(id: string): Promise<ActionState> {
  try {
    const { sb } = await need("receive");
    const { data: st, error } = await sb.rpc("pur_receive_all", { p_id: id });
    if (error) return err(error);
    if (st === "received") after(() => notifyRequester(id, "received"));
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

/** When the items should arrive: one date for everything, plus dates for items that come separately (`line_<id>`). */
export async function saveArrival(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { sb } = await need();
    const lines = [...fd.keys()].filter((k) => k.startsWith("line_") && UUID.test(k.slice(5))).map((k) => ({ id: k.slice(5), on: ymdOrNull(str(fd, k)) }));
    const { error } = await sb.rpc("pur_set_arrival", { p_id: id, p_on: ymdOrNull(str(fd, "expected_on")), p_lines: lines });
    if (error) return err(error);
    refresh();
    return { ok: true, savedAt: Date.now(), message: "✓ Saved" };
  } catch (e) {
    return err(e);
  }
}

/** Out-of-pocket purchases: should the items go through Receiving? */
export async function setCheckIn(id: string, on: boolean): Promise<ActionState> {
  try {
    const { sb } = await need();
    const { error } = await sb.rpc("pur_set_check_in", { p_id: id, p_on: on });
    if (error) return err(error);
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function addReturn(lineId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, sb } = await need("order", "receive");
    const { error } = await sb.from("pur_returns").insert({
      line_id: lineId, reason: str(fd, "reason", 500) || null, rma_no: str(fd, "rma_no", 80) || null,
      refund_expected: amt(str(fd, "refund_expected")), created_by: me.id,
    });
    if (error) return err(error);
    refresh();
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return err(e);
  }
}

export async function refundReceived(returnId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { sb } = await need("order");
    const amount = amt(str(fd, "refund_amount"));
    if (amount == null || amount <= 0) return { error: "Enter the refund amount." };
    const { error } = await sb.from("pur_returns").update({
      refund_amount: amount, refund_received_on: ymdOrNull(str(fd, "refund_received_on")) ?? new Date().toISOString().slice(0, 10),
    }).eq("id", returnId);
    if (error) return err(error);
    refresh();
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------- reimbursements

export async function payOut(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { sb } = await need("pay_out");
    const method = str(fd, "method");
    const { error } = await sb.rpc("pur_payout", {
      p_id: id, p_amount: amt(str(fd, "amount")), p_paid_on: ymdOrNull(str(fd, "paid_on")),
      p_method: ["check", "zelle", "venmo", "other"].includes(method) ? method : "other",
      p_reference: str(fd, "reference", 120), p_account: uuidOrNull(str(fd, "account_id")),
    });
    if (error) return err(error);
    after(() => notifyRequester(id, "paid"));
    refresh();
    return { ok: true, savedAt: Date.now(), message: "Paid back" };
  } catch (e) {
    return err(e);
  }
}

export async function undoPayout(id: string): Promise<ActionState> {
  try {
    const { sb } = await need("pay_out");
    const { error } = await sb.rpc("pur_undo_payout", { p_id: id });
    if (error) return err(error);
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------- gifts to the team

/** The buyer turns an approved pay-back into a gift. */
export async function makeGift(id: string): Promise<ActionState> {
  try {
    const { sb } = await need();
    const { error } = await sb.rpc("pur_make_gift", { p_id: id });
    if (error) return err(error);
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

/** Finance confirms the receipt; the gift then counts toward the person's total. */
export async function recordGift(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, sb } = await need("pay_out");
    const { data: reached, error } = await sb.rpc("pur_record_gift", { p_id: id, p_amount: amt(str(fd, "amount")) });
    if (error) return err(error);
    const { data: r } = await sb.from("pur_requests").select("requested_by").eq("id", id).maybeSingle();
    // Leads can confirm their own gift, and don't need a message that they just did.
    if (reached === true || r?.requested_by !== me.id) after(() => notifyRequester(id, reached === true ? "gift_sponsor" : "gifted"));
    refresh();
    return { ok: true, savedAt: Date.now(), message: "Gift recorded" };
  } catch (e) {
    return err(e);
  }
}

export async function undoGift(id: string): Promise<ActionState> {
  try {
    const { sb } = await need("pay_out");
    const { error } = await sb.rpc("pur_undo_gift", { p_id: id });
    if (error) return err(error);
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

/** "List me as a sponsor": yes sends the name to a Lead, no also takes a published name down. */
export async function answerSponsor(yes: boolean, name: string): Promise<ActionState> {
  try {
    const { me, sb } = await need();
    const { error } = await sb.rpc("gift_sponsor_answer", { p_yes: yes, p_name: yes ? name.slice(0, 200) : null });
    if (error) return err(error);
    updateTag(GIFT_SPONSORS_TAG);
    if (yes) after(() => notifySponsorReviewers(me.id));
    refresh();
    revalidatePath("/portal/sponsors", "layout");
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return err(e);
  }
}

export async function savePayoutPrefs(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, sb } = await need();
    const method = str(fd, "method");
    const { error } = await sb.from("pur_payout_prefs").upsert({
      user_id: me.id, method: ["check", "zelle", "venmo"].includes(method) ? method : "zelle",
      handle: str(fd, "handle", 200) || null, updated_at: new Date().toISOString(),
    });
    if (error) return err(error);
    refresh();
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return err(e);
  }
}

export async function saveAlertPrefs(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, sb } = await need();
    const { error } = await sb.from("notification_prefs").upsert({
      user_id: me.id, pur_email: fd.get("pur_email") === "on", pur_push: fd.get("pur_push") === "on",
      updated_at: new Date().toISOString(),
    });
    if (error) return err(error);
    refresh();
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------- files

export async function addFile(target: { requestId?: string; orderId?: string }, path: string, name: string, kind: string): Promise<ActionState> {
  try {
    const { me, sb } = await need();
    const { data: added, error } = await sb.from("pur_files").insert({
      request_id: uuidOrNull(target.requestId), order_id: uuidOrNull(target.orderId), bucket: "purchases",
      path, name: name.slice(0, 200), kind: ["quote", "receipt", "invoice", "photo", "other"].includes(kind) ? kind : "other",
      uploaded_by: me.id,
    }).select("id").single();
    if (error) return err(error);
    refresh();
    return { ok: true, id: added.id as string };
  } catch (e) {
    return err(e);
  }
}

export async function removeFile(id: string): Promise<ActionState> {
  try {
    const { sb } = await need();
    const { data: f } = await sb.from("pur_files").select("bucket, path").eq("id", id).maybeSingle();
    const may = f?.bucket === "purchases" && await mayRemove(sb, "purchases", f.path as string);
    const { error, count } = await sb.from("pur_files").delete({ count: "exact" }).eq("id", id);
    if (error) return err(error);
    if (!count) return { error: "You can't remove that one." };
    if (f && may) await dropAppFile("purchases", f.path as string);
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------- vendors

export async function saveVendor(id: string | null, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, sb } = await need("manage_vendors");
    const name = str(fd, "name", 120);
    if (!name) return { error: "Name the vendor." };
    const days = parseInt(str(fd, "ship_days"), 10);
    const row = {
      name, website: str(fd, "website", 200) || null,
      default_category_id: uuidOrNull(str(fd, "default_category_id")),
      tax_exempt: fd.get("tax_exempt") === "on",
      tax_cert_expires: ymdOrNull(str(fd, "tax_cert_expires")),
      account_owner: str(fd, "account_owner", 120) || null,
      preferred_method_id: uuidOrNull(str(fd, "preferred_method_id")),
      ship_days: Number.isFinite(days) && days >= 0 && days <= 365 ? days : null,
      notes: str(fd, "notes", 2000) || null,
      archived_at: fd.get("archived") === "on" ? new Date().toISOString() : null,
    };
    const { data, error } = id
      ? await sb.from("pur_vendors").update(row).eq("id", id).select("id").single()
      : await sb.from("pur_vendors").insert({ ...row, created_by: me.id }).select("id").single();
    if (error) return { error: error.code === "23505" ? `There's already a vendor called “${name}”.` : error.message };
    refresh();
    return { ok: true, id: data.id as string, savedAt: Date.now(), message: id ? "Saved" : `Added ${name}` };
  } catch (e) {
    return err(e);
  }
}

export async function setVendorCert(id: string, path: string | null): Promise<ActionState> {
  try {
    const { sb } = await need("manage_vendors");
    const { data: old } = await sb.from("pur_vendors").select("tax_cert_path").eq("id", id).maybeSingle();
    const was = old?.tax_cert_path as string | null, may = was !== path && await mayRemove(sb, "purchases", was);
    const { error } = await sb.from("pur_vendors").update({ tax_cert_path: path, ...(path ? { tax_exempt: true } : {}) }).eq("id", id);
    if (error) return err(error);
    if (was && may) await dropAppFile("purchases", was);
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

/** Merge a duplicate vendor into another: its purchases and orders move over, then it's deleted. */
export async function mergeVendor(fromId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const into = uuidOrNull(str(fd, "into"));
  try {
    const { sb } = await need("manage_vendors");
    if (!into || into === fromId) return { error: "Pick the vendor to keep." };
    const { error } = await sb.rpc("pur_merge_vendor", { p_from: fromId, p_into: into });
    if (error) return err(error);
    refresh();
  } catch (e) {
    return err(e);
  }
  redirect(`/portal/purchases/vendors/${into}`);
}
