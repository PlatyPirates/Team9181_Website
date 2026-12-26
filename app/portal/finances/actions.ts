"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { dropAppFile, mayRemove } from "@/lib/app-files";
import { requireMember } from "@/lib/auth";
import { getFinContext } from "@/lib/finance-server";
import { parseAmount, type FinPerm } from "@/lib/finance";

export type ActionState = { error?: string; ok?: boolean; savedAt?: number; message?: string; id?: string };

const UUID = /^[0-9a-f-]{36}$/i;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const SEASON = /^\d{4}-\d{2}$/;
const str = (fd: FormData, k: string, max = 2000) => String(fd.get(k) ?? "").trim().slice(0, max);
const uuidOrNull = (v: string) => (UUID.test(v) ? v : null);
const err = (e: unknown, fallback = "Couldn't save.") => ({ error: (e instanceof Error ? e.message : fallback).replace(/^.*?ERROR:\s*/, "") });

async function need(...perms: FinPerm[]) {
  const me = await requireMember("/portal/finances");
  const ctx = await getFinContext(me);
  if (perms.length && !perms.some((p) => ctx.can(p))) throw new Error("You don't have permission to do that.");
  return { me, ctx, sb: await createClient() };
}

function refresh() {
  revalidatePath("/portal/finances", "layout");
}

function money(fd: FormData, k: string): number | null {
  const n = parseAmount(str(fd, k, 40));
  return n != null && n > 0 ? n : null;
}

// ---------------------------------------------------------------- ledger

export async function saveExpense(id: string | null, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, sb } = await need("record");
    const amount = money(fd, "amount");
    const spent_on = str(fd, "spent_on");
    const description = str(fd, "description", 300);
    const category_id = uuidOrNull(str(fd, "category_id"));
    if (!amount) return { error: "Enter an amount above zero." };
    if (!YMD.test(spent_on)) return { error: "Pick the date it was spent." };
    if (!description) return { error: "Say what it was for." };
    if (!category_id) return { error: "Pick a category." };
    const paid_by = str(fd, "paid_by") === "person" ? "person" : "team";
    const status = ["paid", "approved", "requested", "declined", "void"].includes(str(fd, "status")) ? str(fd, "status") : "paid";
    const reimbursed_on = str(fd, "reimbursed_on");
    const row = {
      spent_on, description, amount, category_id, status, paid_by,
      vendor: str(fd, "vendor", 200) || null,
      fund_id: uuidOrNull(str(fd, "fund_id")),
      account_id: uuidOrNull(str(fd, "account_id")),
      reimburse_to: paid_by === "person" ? uuidOrNull(str(fd, "reimburse_to")) : null,
      reimbursed_on: paid_by === "person" && YMD.test(reimbursed_on) ? reimbursed_on : null,
      notes: str(fd, "notes", 2000) || null,
      season: "", // set by the database from the date
    };
    if (id) {
      const { error } = await sb.from("fin_expenses").update(row).eq("id", id);
      if (error) return { error: error.message };
      refresh();
      return { ok: true, savedAt: Date.now(), id };
    }
    const { data, error } = await sb.from("fin_expenses").insert({ ...row, created_by: me.id }).select("id").single();
    if (error) return { error: error.message };
    refresh();
    return { ok: true, savedAt: Date.now(), id: data.id as string, message: "Saved" };
  } catch (e) {
    return err(e);
  }
}

export async function saveIncome(id: string | null, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, sb } = await need("record");
    const amount = money(fd, "amount");
    const received_on = str(fd, "received_on");
    const category_id = uuidOrNull(str(fd, "category_id"));
    if (!amount) return { error: "Enter an amount above zero." };
    if (!YMD.test(received_on)) return { error: "Pick the date it came in." };
    if (!category_id) return { error: "Pick a category." };
    const row = {
      received_on, amount, category_id,
      source_name: str(fd, "source_name", 200) || null,
      description: str(fd, "description", 300) || null,
      fund_id: uuidOrNull(str(fd, "fund_id")),
      account_id: uuidOrNull(str(fd, "account_id")),
      notes: str(fd, "notes", 2000) || null,
      season: "",
    };
    if (id) {
      const { error } = await sb.from("fin_income").update(row).eq("id", id);
      if (error) return { error: error.message };
      refresh();
      return { ok: true, savedAt: Date.now(), id };
    }
    const { data, error } = await sb.from("fin_income").insert({ ...row, created_by: me.id }).select("id").single();
    if (error) return { error: error.message };
    refresh();
    return { ok: true, savedAt: Date.now(), id: data.id as string };
  } catch (e) {
    return err(e);
  }
}

export async function deleteEntry(kind: "expense" | "income", id: string): Promise<ActionState> {
  try {
    const { sb } = await need("record", "submit_expense");
    if (!UUID.test(id)) return { error: "Not found." };
    const table = kind === "income" ? "fin_income" : "fin_expenses";
    const path = kind === "expense" ? (await sb.from("fin_expenses").select("receipt_path").eq("id", id).maybeSingle()).data?.receipt_path as string | null : null;
    const may = await mayRemove(sb, "finance", path);
    const { error, count } = await sb.from(table).delete({ count: "exact" }).eq("id", id);
    if (error) return { error: error.message };
    if (!count) return { error: "You can't delete that one." };
    if (path && may) await dropAppFile("finance", path);
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function setEntryCategory(kind: "expense" | "income", id: string, categoryId: string): Promise<ActionState> {
  try {
    const { sb } = await need("record");
    if (!UUID.test(id) || !UUID.test(categoryId)) return { error: "Pick a category." };
    const { error } = await sb.from(kind === "income" ? "fin_income" : "fin_expenses").update({ category_id: categoryId, season: "" }).eq("id", id);
    if (error) return { error: error.message };
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function attachReceipt(id: string, path: string | null): Promise<ActionState> {
  try {
    const { sb } = await need("record", "submit_expense");
    if (!UUID.test(id)) return { error: "Not found." };
    if (path && (!path.startsWith(`receipts/${id}/`) || path.includes(".."))) return { error: "Upload failed. Try again." };
    const { data: cur } = await sb.from("fin_expenses").select("receipt_path").eq("id", id).maybeSingle();
    const old = cur?.receipt_path as string | null, may = old !== path && await mayRemove(sb, "finance", old);
    const { error, count } = await sb.from("fin_expenses").update({ receipt_path: path }, { count: "exact" }).eq("id", id);
    if (error) return { error: error.message };
    if (!count) return { error: "You can't change that one." };
    if (old && may) await dropAppFile("finance", old);
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------- requests

export async function submitRequest(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, sb } = await need("submit_expense", "record");
    const amount = money(fd, "amount");
    const spent_on = str(fd, "spent_on");
    const description = str(fd, "description", 300);
    const category_id = uuidOrNull(str(fd, "category_id"));
    if (!amount) return { error: "Enter an amount above zero." };
    if (!YMD.test(spent_on)) return { error: "Pick the date you bought it (or will)." };
    if (!description) return { error: "Say what it was for." };
    if (!category_id) return { error: "Pick the closest category. The treasurer can change it." };
    const paid_by = str(fd, "paid_by") === "team" ? "team" : "person";
    const { data, error } = await sb.from("fin_expenses").insert({
      spent_on, description, amount, category_id, status: "requested", paid_by,
      vendor: str(fd, "vendor", 200) || null,
      reimburse_to: paid_by === "person" ? me.id : null,
      notes: str(fd, "notes", 2000) || null,
      requested_by: me.id, created_by: me.id, season: "",
    }).select("id").single();
    if (error) return { error: error.message };
    refresh();
    return { ok: true, savedAt: Date.now(), id: data.id as string, message: "Sent for approval" };
  } catch (e) {
    return err(e);
  }
}

export async function decideRequest(id: string, approve: boolean, note: string): Promise<ActionState> {
  try {
    const { sb } = await need("approve", "record");
    if (!UUID.test(id)) return { error: "Not found." };
    const { error, count } = await sb.from("fin_expenses")
      .update({ status: approve ? "approved" : "declined", decision_note: note.slice(0, 500) || null }, { count: "exact" })
      .eq("id", id).eq("status", "requested");
    if (error) return { error: error.message };
    if (!count) return { error: "That request was already handled." };
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function markPaid(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { sb } = await need("record");
    const on = str(fd, "paid_on");
    const { data: cur } = await sb.from("fin_expenses").select("paid_by").eq("id", id).maybeSingle();
    if (!cur) return { error: "Not found." };
    const { error } = await sb.from("fin_expenses").update({
      status: "paid",
      account_id: uuidOrNull(str(fd, "account_id")),
      ...(cur.paid_by === "person" ? { reimbursed_on: YMD.test(on) ? on : new Date().toISOString().slice(0, 10) } : {}),
    }).eq("id", id);
    if (error) return { error: error.message };
    refresh();
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------- budget

export async function saveBudget(season: string, lines: { categoryId: string; amount: number | null }[]): Promise<ActionState> {
  try {
    const { me, sb } = await need("manage_budget");
    if (!SEASON.test(season)) return { error: "Pick a season." };
    const set = lines.filter((l) => UUID.test(l.categoryId) && l.amount != null && l.amount >= 0);
    const clear = lines.filter((l) => UUID.test(l.categoryId) && l.amount == null).map((l) => l.categoryId);
    if (set.length) {
      const { error } = await sb.from("fin_budget_lines").upsert(
        set.map((l) => ({ season, category_id: l.categoryId, amount: Math.round(l.amount! * 100) / 100, updated_by: me.id, updated_at: new Date().toISOString() })),
      );
      if (error) return { error: error.message };
    }
    if (clear.length) {
      const { error } = await sb.from("fin_budget_lines").delete().eq("season", season).in("category_id", clear);
      if (error) return { error: error.message };
    }
    refresh();
    return { ok: true, savedAt: Date.now(), message: "Budget saved" };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------- fees

export async function createSchedule(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, sb } = await need("manage_fees");
    const season = str(fd, "season");
    const name = str(fd, "name", 120);
    const amount = parseAmount(str(fd, "amount", 40));
    const due = str(fd, "due_on");
    if (!SEASON.test(season)) return { error: "Pick a season." };
    if (!name) return { error: "Name the fee, like “Season dues”." };
    if (amount == null || amount < 0) return { error: "Enter the amount each student owes." };
    const applies = str(fd, "applies_to");
    const { data, error } = await sb.from("fin_fee_schedules").insert({
      season, name, amount, due_on: YMD.test(due) ? due : null,
      applies_to: ["all", "new", "returning", "travelers", "custom"].includes(applies) ? applies : "all",
      fund_id: uuidOrNull(str(fd, "fund_id")), notes: str(fd, "notes", 1000) || null, created_by: me.id,
    }).select("id").single();
    if (error) return { error: error.message };
    refresh();
    return { ok: true, savedAt: Date.now(), id: data.id as string };
  } catch (e) {
    return err(e);
  }
}

export async function updateSchedule(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { sb } = await need("manage_fees");
    const name = str(fd, "name", 120);
    const due = str(fd, "due_on");
    if (!name) return { error: "Name the fee." };
    const { error } = await sb.from("fin_fee_schedules").update({
      name, due_on: YMD.test(due) ? due : null, fund_id: uuidOrNull(str(fd, "fund_id")), notes: str(fd, "notes", 1000) || null,
      archived_at: fd.get("archived") === "on" ? new Date().toISOString() : null,
    }).eq("id", id);
    if (error) return { error: error.message };
    refresh();
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return err(e);
  }
}

export async function billStudents(scheduleId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { sb } = await need("manage_fees");
    const ids = fd.getAll("student").map(String).filter((v) => UUID.test(v));
    if (!ids.length) return { error: "Tick at least one student." };
    const { data: sch } = await sb.from("fin_fee_schedules").select("amount").eq("id", scheduleId).maybeSingle();
    if (!sch) return { error: "Fee not found." };
    const { error } = await sb.from("fin_fee_charges").upsert(
      ids.map((student_id) => ({ schedule_id: scheduleId, student_id, amount_due: Number(sch.amount) })),
      { onConflict: "schedule_id,student_id", ignoreDuplicates: true },
    );
    if (error) return { error: error.message };
    refresh();
    return { ok: true, savedAt: Date.now(), message: `Billed ${ids.length} student${ids.length === 1 ? "" : "s"}` };
  } catch (e) {
    return err(e);
  }
}

export async function recordPayment(chargeId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, sb } = await need("manage_fees");
    const amount = money(fd, "amount");
    const paid_on = str(fd, "paid_on");
    if (!amount) return { error: "Enter the amount paid." };
    const method = str(fd, "method");
    const { error } = await sb.from("fin_fee_payments").insert({
      charge_id: chargeId, amount, paid_on: YMD.test(paid_on) ? paid_on : new Date().toISOString().slice(0, 10),
      method: ["cash", "check", "online", "other"].includes(method) ? method : "other",
      reference: str(fd, "reference", 120) || null, account_id: uuidOrNull(str(fd, "account_id")), recorded_by: me.id,
    });
    if (error) return { error: error.message };
    refresh();
    return { ok: true, savedAt: Date.now(), message: "Payment recorded" };
  } catch (e) {
    return err(e);
  }
}

export async function setWaiver(chargeId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, sb } = await need("manage_fees");
    const amt = parseAmount(str(fd, "waived_amount", 40)) ?? 0;
    const { error } = await sb.from("fin_fee_charges").update({ waived_amount: Math.max(0, amt) }).eq("id", chargeId);
    if (error) return { error: error.message.includes("check") ? "A waiver can't be more than the fee." : error.message };
    const reason = str(fd, "reason", 1000);
    if (amt > 0) {
      await sb.from("fin_fee_waiver_notes").upsert({ charge_id: chargeId, reason: reason || null, set_by: me.id, set_at: new Date().toISOString() });
    } else {
      await sb.from("fin_fee_waiver_notes").delete().eq("charge_id", chargeId);
    }
    refresh();
    return { ok: true, savedAt: Date.now(), message: amt > 0 ? "Waiver saved" : "Waiver removed" };
  } catch (e) {
    return err(e);
  }
}

export async function voidPayment(id: string): Promise<ActionState> {
  try {
    const { sb } = await need("manage_fees");
    const { error } = await sb.from("fin_fee_payments").update({ voided_at: new Date().toISOString() }).eq("id", id);
    if (error) return { error: error.message };
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function removeCharge(id: string): Promise<ActionState> {
  try {
    const { sb } = await need("manage_fees");
    const { count } = await sb.from("fin_fee_payments").select("id", { count: "exact", head: true }).eq("charge_id", id).is("voided_at", null);
    if (count) return { error: "This student has payments on this fee. Void them first, or give a waiver instead." };
    const { error } = await sb.from("fin_fee_charges").delete().eq("id", id);
    if (error) return { error: error.message };
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------- import

export interface ImportRow {
  date: string; amount: number; description: string; party?: string | null; categoryId: string; fundId?: string | null; kind: "expense" | "income";
}

export async function importRows(kind: "expenses" | "income" | "statement", fileName: string, rows: ImportRow[], accountId: string | null): Promise<ActionState> {
  try {
    const { me, sb } = await need("record");
    const good = rows.filter((r) => YMD.test(r.date) && r.amount > 0 && UUID.test(r.categoryId) && r.description);
    if (!good.length) return { error: "No rows to import. Check the date, amount and category columns." };
    if (good.length > 2000) return { error: "Import up to 2,000 rows at a time." };
    const { data: batch, error: bErr } = await sb.from("fin_import_batches")
      .insert({ kind, file_name: fileName.slice(0, 200) || "Pasted rows", row_count: good.length, created_by: me.id }).select("id").single();
    if (bErr) return { error: bErr.message };
    const account_id = accountId && UUID.test(accountId) ? accountId : null;
    const exp = good.filter((r) => r.kind === "expense").map((r) => ({
      spent_on: r.date, amount: r.amount, description: r.description.slice(0, 300), vendor: r.party?.slice(0, 200) || null,
      category_id: r.categoryId, fund_id: r.fundId && UUID.test(r.fundId) ? r.fundId : null, account_id, status: "paid",
      import_batch_id: batch.id, created_by: me.id, season: "",
    }));
    const inc = good.filter((r) => r.kind === "income").map((r) => ({
      received_on: r.date, amount: r.amount, description: r.description.slice(0, 300), source_name: r.party?.slice(0, 200) || null,
      category_id: r.categoryId, fund_id: r.fundId && UUID.test(r.fundId) ? r.fundId : null, account_id,
      import_batch_id: batch.id, created_by: me.id, season: "",
    }));
    for (let i = 0; i < exp.length; i += 500) {
      const { error } = await sb.from("fin_expenses").insert(exp.slice(i, i + 500));
      if (error) { await sb.from("fin_import_batches").delete().eq("id", batch.id); return { error: error.message }; }
    }
    for (let i = 0; i < inc.length; i += 500) {
      const { error } = await sb.from("fin_income").insert(inc.slice(i, i + 500));
      if (error) { await sb.from("fin_import_batches").delete().eq("id", batch.id); return { error: error.message }; }
    }
    refresh();
    return { ok: true, savedAt: Date.now(), message: `Imported ${exp.length} expense${exp.length === 1 ? "" : "s"} and ${inc.length} income row${inc.length === 1 ? "" : "s"}.` };
  } catch (e) {
    return err(e);
  }
}

export async function importBudget(season: string, fileName: string, lines: { categoryId: string; amount: number }[]): Promise<ActionState> {
  const r = await saveBudget(season, lines.map((l) => ({ categoryId: l.categoryId, amount: l.amount })));
  if (r.ok) {
    try {
      const { me, sb } = await need("manage_budget");
      await sb.from("fin_import_batches").insert({ kind: "budget", file_name: fileName.slice(0, 200) || "Pasted budget", row_count: lines.length, created_by: me.id });
    } catch { /* the budget itself saved */ }
  }
  return r;
}

export async function undoImport(batchId: string): Promise<ActionState> {
  try {
    const { sb } = await need("record");
    if (!UUID.test(batchId)) return { error: "Not found." };
    const { error } = await sb.from("fin_import_batches").delete().eq("id", batchId);
    if (error) return { error: error.message };
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

/** Rows already in the ledger for these dates, to flag duplicates before importing a statement again. */
export async function existingForDates(dates: string[]): Promise<{ date: string; amount: number; kind: "expense" | "income" }[]> {
  const { sb } = await need("record");
  const ds = Array.from(new Set(dates.filter((d) => YMD.test(d)))).slice(0, 1000);
  if (!ds.length) return [];
  const [e, i] = await Promise.all([
    sb.from("fin_expenses").select("spent_on, amount").in("spent_on", ds).neq("status", "void"),
    sb.from("fin_income").select("received_on, amount").in("received_on", ds),
  ]);
  return [
    ...(e.data ?? []).map((r) => ({ date: r.spent_on as string, amount: Number(r.amount), kind: "expense" as const })),
    ...(i.data ?? []).map((r) => ({ date: r.received_on as string, amount: Number(r.amount), kind: "income" as const })),
  ];
}
