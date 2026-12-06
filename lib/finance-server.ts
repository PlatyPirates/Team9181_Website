import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { requireMember, type Member } from "@/lib/auth";
import { seasonFor } from "@/lib/funding";
import {
  CATEGORY_COLS, CategoryTree, FUND_COLS, type Account, type Category, type FinPerm, type Flow, type Fund,
} from "@/lib/finance";

export type SB = Awaited<ReturnType<typeof createClient>>;

export interface FinSettings { treasurer_id: string | null; sankey_min_share: number; season_start_month: number; season_goal: number | null }

export interface FinContext {
  me: Member;
  perms: Set<FinPerm>;
  can: (p: FinPerm) => boolean;
  settings: FinSettings;
  tree: CategoryTree;
  funds: Fund[];
  currentSeason: string;
}

export const getFinContext = cache(async (me: Member): Promise<FinContext> => {
  const sb = await createClient();
  const [{ data: perms }, { data: settings }, { data: fs }, { data: cats }, { data: funds }] = await Promise.all([
    sb.rpc("fin_my_perms"),
    sb.from("fin_settings").select("treasurer_id, sankey_min_share").maybeSingle(),
    sb.from("funding_settings").select("season_start_month, season_goal").maybeSingle(),
    sb.from("fin_categories").select(CATEGORY_COLS),
    sb.from("fin_funds").select(FUND_COLS).order("season", { ascending: false }).order("name"),
  ]);
  const set = new Set<FinPerm>(((perms as string[] | null) ?? []) as FinPerm[]);
  const st: FinSettings = {
    treasurer_id: (settings?.treasurer_id as string) ?? null,
    sankey_min_share: settings?.sankey_min_share != null ? Number(settings.sankey_min_share) : 0.02,
    season_start_month: (fs?.season_start_month as number) ?? 8,
    season_goal: fs?.season_goal != null ? Number(fs.season_goal) : null,
  };
  return {
    me,
    perms: set,
    can: (p) => set.has(p),
    settings: st,
    tree: new CategoryTree((cats ?? []) as Category[]),
    funds: ((funds ?? []) as Fund[]).map((f) => ({ ...f, allowed_category_ids: f.allowed_category_ids ?? [] })),
    currentSeason: seasonFor(new Date(), st.season_start_month),
  };
});

/** Signed-in member + finance context. With `perm`, people without it go to the app's landing. */
export async function requireFin(path: string, perm?: FinPerm | FinPerm[]) {
  const me = await requireMember(path);
  const ctx = await getFinContext(me);
  // Students only get in when someone granted them access (see 0024_app_access.sql).
  if (!ctx.can("open_app")) redirect("/portal");
  const need = perm == null ? [] : Array.isArray(perm) ? perm : [perm];
  if (need.length && !need.some((p) => ctx.can(p))) redirect("/portal/finances");
  return ctx;
}

/** Every money movement, aggregated by season and month (empty without view_summary). */
export const loadFlows = cache(async (): Promise<Flow[]> => {
  const sb = await createClient();
  const { data, error } = await sb.rpc("fin_flows", { p_season: null });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Flow[]).map((f) => ({ ...f, amount: Number(f.amount) }));
});

export function seasonsFrom(flows: Flow[], current: string, extra: string[] = []): string[] {
  const set = new Set<string>([current, ...extra, ...flows.map((f) => f.season)]);
  return Array.from(set).filter((s) => /^\d{4}-\d{2}$/.test(s)).sort().reverse();
}

export async function peopleNames(sb: SB, ids: (string | null | undefined)[]): Promise<Record<string, string>> {
  const unique = Array.from(new Set(ids.filter(Boolean) as string[]));
  if (!unique.length) return {};
  const { data } = await sb.from("profiles").select("id, full_name, username").in("id", unique);
  return Object.fromEntries((data ?? []).map((p) => [p.id as string, (p.full_name as string) || (p.username as string)]));
}

export async function loadAccounts(sb: SB): Promise<Account[]> {
  const { data } = await sb.from("fin_accounts").select("*").order("sort").order("name");
  return ((data ?? []) as Account[]).map((a) => ({ ...a, opening_balance: Number(a.opening_balance) }));
}

export async function signReceipts(sb: SB, paths: (string | null | undefined)[], seconds = 600): Promise<Record<string, string>> {
  const unique = Array.from(new Set(paths.filter(Boolean) as string[]));
  if (!unique.length) return {};
  const { data } = await sb.storage.from("finance").createSignedUrls(unique, seconds);
  const out: Record<string, string> = {};
  for (const d of data ?? []) if (d.path && d.signedUrl) out[d.path] = d.signedUrl;
  return out;
}

export async function pendingRequests(ctx: FinContext): Promise<number> {
  if (!ctx.can("approve") && !ctx.can("record")) return 0;
  const sb = await createClient();
  // Requests now live in the Purchases app; count only leftovers from the old Finances flow.
  const { count } = await sb.from("fin_expenses").select("id", { count: "exact", head: true })
    .in("status", ctx.can("approve") ? ["requested"] : ["approved"]).is("purchase_id", null);
  return count ?? 0;
}

// ---------------------------------------------------------------- totals

export interface SeasonTotals {
  received: number;      // money in, received (no carry)
  pledged: number;       // money in, promised but not received
  spent: number;         // paid
  committed: number;     // approved, not paid
  carry: number;
  /** Per category id (money in by stream/category, money out by category), received/paid only. */
  byCategory: Map<string, number>;
  byCategoryPledged: Map<string, number>;
}

export function seasonTotals(flows: Flow[], season: string, carry: number): SeasonTotals {
  const t: SeasonTotals = { received: 0, pledged: 0, spent: 0, committed: 0, carry, byCategory: new Map(), byCategoryPledged: new Map() };
  for (const f of flows) {
    if (f.season !== season || f.src === "opening") continue;
    const isIn = f.src.startsWith("cat:") && f.dst.startsWith("fund:");
    const isOut = f.src.startsWith("fund:") && f.dst.startsWith("cat:");
    if (!isIn && !isOut) continue;
    const cat = (isIn ? f.src : f.dst).slice(4);
    const m = f.pledged ? t.byCategoryPledged : t.byCategory;
    m.set(cat, (m.get(cat) ?? 0) + f.amount);
    if (isIn) { if (f.pledged) t.pledged += f.amount; else t.received += f.amount; }
    else { if (f.pledged) t.committed += f.amount; else t.spent += f.amount; }
  }
  return t;
}

/** Cash on hand today: opening balances + everything received − everything paid, across all seasons. */
export function cashOnHand(flows: Flow[]): number {
  let n = 0;
  for (const f of flows) {
    if (f.pledged) continue;
    if (f.src === "opening") n += f.amount;
    else if (f.dst.startsWith("fund:") && f.src.startsWith("cat:")) n += f.amount;
    else if (f.src.startsWith("fund:")) n -= f.amount;
  }
  return Math.round(n * 100) / 100;
}

export function sumSubtree(tree: CategoryTree, by: Map<string, number>, id: string): number {
  return tree.subtree(id).reduce((s, c) => s + (by.get(c) ?? 0), 0);
}

// ---------------------------------------------------------------- my fees

export interface MyCharge {
  id: string; scheduleId: string; studentId: string; studentName: string; schedule: string; season: string; dueOn: string | null;
  amountDue: number; waived: number; paid: number; owed: number;
}

/** Fee charges for me and for students linked to me as a parent. */
export async function myCharges(ctx: FinContext, season?: string): Promise<MyCharge[]> {
  const sb = await createClient();
  const { data: links } = await sb.from("guardian_links").select("student_id").eq("parent_id", ctx.me.id);
  const ids = [ctx.me.id, ...((links ?? []).map((l) => l.student_id as string))];
  return loadCharges(sb, { studentIds: ids, season });
}

export async function loadCharges(sb: SB, opts: { studentIds?: string[]; scheduleId?: string; season?: string }): Promise<MyCharge[]> {
  let q = sb.from("fin_fee_charges").select("id, schedule_id, student_id, amount_due, waived_amount, fin_fee_schedules!inner(name, season, due_on, archived_at)");
  if (opts.studentIds) q = q.in("student_id", opts.studentIds);
  if (opts.scheduleId) q = q.eq("schedule_id", opts.scheduleId);
  if (opts.season) q = q.eq("fin_fee_schedules.season", opts.season);
  const { data } = await q;
  const rows = (data ?? []) as unknown as {
    id: string; schedule_id: string; student_id: string; amount_due: number; waived_amount: number;
    fin_fee_schedules: { name: string; season: string; due_on: string | null; archived_at: string | null };
  }[];
  const live = rows.filter((r) => !r.fin_fee_schedules.archived_at);
  if (!live.length) return [];
  const [{ data: pays }, names] = await Promise.all([
    sb.from("fin_fee_payments").select("charge_id, amount").in("charge_id", live.map((r) => r.id)).is("voided_at", null),
    peopleNames(sb, live.map((r) => r.student_id)),
  ]);
  const paid = new Map<string, number>();
  for (const p of pays ?? []) paid.set(p.charge_id as string, (paid.get(p.charge_id as string) ?? 0) + Number(p.amount));
  return live.map((r) => {
    const due = Number(r.amount_due), w = Number(r.waived_amount), pd = paid.get(r.id) ?? 0;
    return {
      id: r.id, scheduleId: r.schedule_id, studentId: r.student_id, studentName: names[r.student_id] ?? "Student", schedule: r.fin_fee_schedules.name,
      season: r.fin_fee_schedules.season, dueOn: r.fin_fee_schedules.due_on, amountDue: due, waived: w, paid: pd,
      owed: Math.max(0, Math.round((due - w - pd) * 100) / 100),
    };
  }).sort((a, b) => a.studentName.localeCompare(b.studentName) || (a.dueOn ?? "").localeCompare(b.dueOn ?? ""));
}
