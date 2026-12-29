"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { requireMember } from "@/lib/auth";
import { getFinContext } from "@/lib/finance-server";
import { parseAmount, type FinPerm } from "@/lib/finance";
import { addMonths, type Subscription } from "@/lib/subscriptions";
import { todayCT } from "@/lib/funding";

export type ActionState = { error?: string; ok?: boolean; savedAt?: number; message?: string; id?: string };

const UUID = /^[0-9a-f-]{36}$/i;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const str = (fd: FormData, k: string, max = 2000) => String(fd.get(k) ?? "").trim().slice(0, max);
const uuidOrNull = (v: string) => (UUID.test(v) ? v : null);
const ymdOrNull = (v: string) => (YMD.test(v) ? v : null);
const err = (e: unknown, fallback = "Couldn't save.") => ({
  error: (e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : fallback)
    .replace(/^.*?ERROR:\s*/, ""),
});

async function need(...perms: FinPerm[]) {
  const me = await requireMember("/portal/finances/subscriptions");
  const ctx = await getFinContext(me);
  if (!ctx.can("open_app") || (perms.length && !perms.some((p) => ctx.can(p)))) throw new Error("You don't have permission to do that.");
  return { me, ctx, sb: await createClient() };
}

function refresh() {
  revalidatePath("/portal/finances", "layout");
  revalidatePath("/portal", "page");
}

function cycleFrom(fd: FormData): number | null {
  const preset = str(fd, "cycle_months");
  const n = preset === "custom" ? Number(str(fd, "cycle_custom")) : Number(preset);
  return Number.isInteger(n) && n >= 1 && n <= 120 ? n : null;
}

/** Add an existing subscription, or edit one. */
export async function saveSubscription(id: string | null, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, ctx, sb } = await need("manage_subscriptions");
    const name = str(fd, "name", 160);
    if (!name) return { error: "Give it a name, like “Claude Team plan” or “team9181.org domain”." };
    const amount = parseAmount(str(fd, "amount", 40));
    if (amount == null || amount < 0) return { error: "Enter what it costs each billing cycle." };
    const cycle = cycleFrom(fd);
    if (!cycle) return { error: "Pick how often it bills (1 to 120 months)." };
    const nextDue = ymdOrNull(str(fd, "next_due"));
    if (!nextDue) return { error: "Pick the next renewal (or expiry) date." };
    let manage = str(fd, "manage_url", 500);
    if (manage && !/^https?:\/\//i.test(manage)) manage = `https://${manage}`;
    const vendorId = uuidOrNull(str(fd, "vendor_id"));
    const vendorText = str(fd, "vendor", 120) || null;
    const remind = Number(str(fd, "remind_days"));
    const row = {
      name,
      kind: str(fd, "kind") === "renewal" ? "renewal" : "subscription",
      vendor_id: vendorId,
      vendor: vendorId ? null : vendorText,
      amount: Math.round(amount * 100) / 100,
      cycle_months: cycle,
      next_due: nextDue,
      started_on: ymdOrNull(str(fd, "started_on")),
      auto_renew: fd.get("auto_renew") === "on",
      owner_id: uuidOrNull(str(fd, "owner_id")),
      remind_days: Number.isInteger(remind) && remind >= 0 && remind <= 180 ? remind : 14,
      account_login: str(fd, "account_login", 200) || null,
      manage_url: manage || null,
      method_id: uuidOrNull(str(fd, "method_id")),
      category_id: uuidOrNull(str(fd, "category_id")),
      fund_id: uuidOrNull(str(fd, "fund_id")),
      notes: str(fd, "notes", 2000) || null,
    };
    if (/password|passwd|pwd\s*[:=]/i.test(`${row.account_login ?? ""} ${row.notes ?? ""}`)) {
      return { error: "Please don't store passwords here. Keep them in Team Credentials and just note which account it's under." };
    }
    if (!id) {
      const { data, error } = await sb.from("fin_subscriptions").insert({ ...row, created_by: me.id }).select("id").single();
      if (error) return err(error);
      await sb.from("fin_subscription_events").insert({
        sub_id: data.id, kind: "added", due_after: nextDue, amount: row.amount, note: "Set up in Finances", actor_id: me.id,
      });
      refresh();
      redirect(`/portal/finances/subscriptions/${data.id}`);
    }
    const { data: before } = await sb.from("fin_subscriptions").select("amount, cycle_months, next_due").eq("id", id).maybeSingle();
    const { error } = await sb.from("fin_subscriptions").update(row).eq("id", id);
    if (error) return err(error);
    if (before && (Number(before.amount) !== row.amount || before.cycle_months !== cycle || before.next_due !== nextDue)) {
      const bits = [
        Number(before.amount) !== row.amount && `cost ${before.amount} → ${row.amount}`,
        before.cycle_months !== cycle && `cycle ${before.cycle_months} → ${cycle} months`,
        before.next_due !== nextDue && "date changed",
      ].filter(Boolean).join(", ");
      await sb.from("fin_subscription_events").insert({
        sub_id: id, kind: "changed", due_before: before.next_due, due_after: nextDue, amount: row.amount, note: bits, actor_id: ctx.me.id,
      });
    }
    refresh();
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) throw e;
    return err(e);
  }
}

/** It was paid / renewed: move the date forward, optionally record the payment in the Ledger. */
export async function renewSubscription(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, ctx, sb } = await need("manage_subscriptions");
    const { data: s } = await sb.from("fin_subscriptions").select("*").eq("id", id).maybeSingle();
    if (!s) return { error: "Not found." };
    const sub = s as Subscription;
    const paidOn = ymdOrNull(str(fd, "paid_on")) ?? todayCT();
    const amount = parseAmount(str(fd, "amount", 40));
    if (amount == null || amount < 0) return { error: "Enter what it cost this time." };
    const nextDue = ymdOrNull(str(fd, "next_due")) ?? addMonths(sub.next_due ?? paidOn, sub.cycle_months);
    if (sub.next_due && nextDue <= sub.next_due) return { error: "The new date should be after the current one." };
    const note = str(fd, "note", 500) || null;

    let expenseId: string | null = null;
    if (fd.get("record") === "on" && amount > 0) {
      if (!ctx.can("record")) return { error: "Recording in the Ledger needs the Record permission. Untick it and ask the treasurer." };
      const categoryId = uuidOrNull(str(fd, "category_id")) ?? sub.category_id;
      if (!categoryId) return { error: "Pick a category so it can go in the Ledger." };
      let accountId: string | null = null;
      if (sub.method_id) {
        const { data: m } = await sb.from("pur_methods").select("account_id").eq("id", sub.method_id).maybeSingle();
        accountId = (m?.account_id as string) ?? null;
      }
      let vendor = sub.vendor;
      if (sub.vendor_id) {
        const { data: v } = await sb.from("pur_vendors").select("name").eq("id", sub.vendor_id).maybeSingle();
        vendor = (v?.name as string) ?? vendor;
      }
      const { data: ex, error } = await sb.from("fin_expenses").insert({
        spent_on: paidOn, description: `${sub.name} (${sub.kind === "renewal" ? "renewal" : "subscription"})`,
        amount: Math.round(amount * 100) / 100, category_id: categoryId, fund_id: sub.fund_id, account_id: accountId,
        vendor, status: "paid", paid_by: "team", notes: note, created_by: me.id, season: "",
      }).select("id").single();
      if (error) return err(error);
      expenseId = ex.id as string;
    }

    const { error } = await sb.from("fin_subscriptions").update({
      next_due: nextDue, amount: Math.round(amount * 100) / 100, status: "active",
    }).eq("id", id);
    if (error) return err(error);
    await sb.from("fin_subscription_events").insert({
      sub_id: id, kind: "renewed", due_before: sub.next_due, due_after: nextDue, amount, note, expense_id: expenseId, actor_id: me.id,
    });
    refresh();
    return { ok: true, savedAt: Date.now(), message: expenseId ? "Renewed and recorded in the Ledger" : "Renewed" };
  } catch (e) {
    return err(e);
  }
}

/** The purchase behind it changed price: use the new price here too, or keep the old one. */
export async function answerPriceAsk(id: string, price: number, update: boolean): Promise<ActionState> {
  try {
    const { sb } = await need("manage_subscriptions");
    const { error } = await sb.rpc("fin_sub_price_answer", { p_id: id, p_price: price, p_update: update });
    if (error) return err(error);
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function cancelSubscription(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, sb } = await need("manage_subscriptions");
    const endsOn = ymdOrNull(str(fd, "ends_on"));
    const note = str(fd, "note", 500) || null;
    const { error } = await sb.from("fin_subscriptions").update({ status: "cancelled", ends_on: endsOn, auto_renew: false }).eq("id", id);
    if (error) return err(error);
    await sb.from("fin_subscription_events").insert({ sub_id: id, kind: "cancelled", due_after: endsOn, note, actor_id: me.id });
    refresh();
    return { ok: true, savedAt: Date.now(), message: "Cancelled" };
  } catch (e) {
    return err(e);
  }
}

export async function reactivateSubscription(id: string): Promise<ActionState> {
  try {
    const { me, sb } = await need("manage_subscriptions");
    const { error } = await sb.from("fin_subscriptions").update({ status: "active" }).eq("id", id);
    if (error) return err(error);
    await sb.from("fin_subscription_events").insert({ sub_id: id, kind: "reactivated", actor_id: me.id });
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function deleteSubscription(id: string): Promise<ActionState> {
  try {
    const { sb } = await need("manage_subscriptions");
    const { error } = await sb.rpc("fin_sub_delete", { p_id: id });
    if (error) return err(error);
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function saveSubAlerts(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, sb } = await need();
    const { error } = await sb.from("notification_prefs").upsert({
      user_id: me.id, sub_email: fd.get("sub_email") === "on", sub_push: fd.get("sub_push") === "on",
      updated_at: new Date().toISOString(),
    });
    if (error) return err(error);
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return err(e);
  }
}
