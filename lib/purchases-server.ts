import "server-only";
import { appFileUrls } from "@/lib/app-files";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { requireMember, type Member } from "@/lib/auth";
import { seasonFor } from "@/lib/funding";
import { CATEGORY_COLS, CategoryTree, FUND_COLS, type Category, type Fund } from "@/lib/finance";
import type { SubPick } from "@/lib/subscriptions";
import type { Receipt } from "@/lib/receipts";
import { SHIP_COLS, type Shipment } from "@/lib/tracking";
import {
  REQUEST_COLS, VENDOR_COLS, type Line, type LinkedPart, type Method, type MyGifts, type Order, type PurPerm, type PurRequest, type PurSettings, type Vendor,
} from "@/lib/purchases";

export type SB = Awaited<ReturnType<typeof createClient>>;

export interface PurContext {
  me: Member;
  perms: Set<PurPerm>;
  can: (p: PurPerm) => boolean;
  settings: PurSettings;
  tree: CategoryTree;
  funds: Fund[];
  vendors: Vendor[];
  methods: Method[];
  currentSeason: string;
}

const num = (v: unknown, d: number) => (v == null ? d : Number(v));

export const getPurContext = cache(async (me: Member): Promise<PurContext> => {
  const sb = await createClient();
  const [{ data: perms }, { data: s }, { data: fs }, { data: cats }, { data: funds }, { data: vendors }, { data: methods }] = await Promise.all([
    sb.rpc("pur_my_perms"),
    sb.from("pur_settings").select("*").maybeSingle(),
    sb.from("funding_settings").select("season_start_month").maybeSingle(),
    sb.from("fin_categories").select(CATEGORY_COLS),
    sb.from("fin_funds").select(FUND_COLS).order("season", { ascending: false }).order("name"),
    sb.from("pur_vendors").select(VENDOR_COLS).order("name"),
    sb.from("pur_methods").select("*").order("sort").order("name"),
  ]);
  const set = new Set<PurPerm>(((perms as string[] | null) ?? []) as PurPerm[]);
  const settings: PurSettings = {
    small_max: num(s?.small_max, 100),
    large_over: num(s?.large_over, 500),
    signoff_over_budget: s?.signoff_over_budget ?? true,
    signoff_restricted: s?.signoff_restricted ?? true,
    overrun_pct: num(s?.overrun_pct, 10),
    overrun_abs: num(s?.overrun_abs, 25),
    emergency_limit: num(s?.emergency_limit, 100),
    gift_sponsor_at: num(s?.gift_sponsor_at, 1000),
    submit_mode: s?.submit_mode === "selected" ? "selected" : "everyone",
    subteams: (s?.subteams as string[] | undefined) ?? [],
  };
  return {
    me,
    perms: set,
    can: (p) => set.has(p),
    settings,
    tree: new CategoryTree((cats ?? []) as Category[]),
    funds: ((funds ?? []) as Fund[]).map((f) => ({ ...f, allowed_category_ids: f.allowed_category_ids ?? [] })),
    vendors: (vendors ?? []) as Vendor[],
    methods: ((methods ?? []) as Method[]).map((m) => ({ ...m, holder_ids: m.holder_ids ?? [] })),
    currentSeason: seasonFor(new Date(), num(fs?.season_start_month, 8)),
  };
});

/** Signed-in member + purchases context. With `perm`, people without any of them go to the app's home. */
export async function requirePur(path: string, perm?: PurPerm | PurPerm[]) {
  const me = await requireMember(path);
  const ctx = await getPurContext(me);
  // Students only get in when someone granted them access (see 0024_app_access.sql).
  if (!ctx.can("open_app")) redirect("/portal");
  const need = perm == null ? [] : Array.isArray(perm) ? perm : [perm];
  if (need.length && !need.some((p) => ctx.can(p))) redirect("/portal/purchases");
  return ctx;
}

export const canApproveAny = (ctx: PurContext) => ctx.can("approve") || ctx.can("approve_big") || ctx.can("finance_signoff");

export interface Waiting { approvals: number; to_order: number; to_receive: number; to_pay: number }
export const waitingCounts = cache(async (): Promise<Waiting> => {
  const sb = await createClient();
  const { data } = await sb.rpc("pur_waiting_counts");
  const row = (Array.isArray(data) ? data[0] : data) as Waiting | undefined;
  return row ?? { approvals: 0, to_order: 0, to_receive: 0, to_pay: 0 };
});

/** My confirmed gifts across all seasons, and where my sponsor listing stands. */
export async function myGifts(sb: SB): Promise<MyGifts | null> {
  const { data } = await sb.rpc("pur_my_gifts");
  const row = (Array.isArray(data) ? data[0] : data) as MyGifts | undefined;
  return row ? { ...row, total: Number(row.total), sponsor_at: Number(row.sponsor_at) } : null;
}

const normalize = (r: PurRequest): PurRequest => ({
  ...r,
  est_shipping: Number(r.est_shipping), est_tax: Number(r.est_tax), est_total: Number(r.est_total),
  approved_total: r.approved_total == null ? null : Number(r.approved_total),
  actual_total: r.actual_total == null ? null : Number(r.actual_total),
  edited_from: r.edited_from == null ? null : Number(r.edited_from),
  split_est: r.split_est == null ? null : Number(r.split_est),
});

export interface ListFilter {
  season?: string; status?: string[]; categoryIds?: string[]; fund?: string; vendor?: string; requester?: string;
  subteam?: string; method?: string; mine?: boolean; ids?: string[]; limit?: number;
  /** Out-of-pocket purchases still waiting to be checked in. */
  toCheckIn?: boolean;
  /** Words to find in the request, its items, its vendor or the text of its receipts. */
  q?: string;
}

export async function loadRequests(sb: SB, me: Member, f: ListFilter = {}): Promise<PurRequest[]> {
  let q = sb.from("pur_requests").select(REQUEST_COLS);
  if (f.season) q = q.eq("season", f.season);
  if (f.status?.length) q = q.in("status", f.status);
  if (f.categoryIds?.length) q = q.in("category_id", f.categoryIds);
  if (f.fund === "general") q = q.is("fund_id", null);
  else if (f.fund) q = q.eq("fund_id", f.fund);
  if (f.vendor) q = q.eq("vendor_id", f.vendor);
  if (f.requester) q = q.eq("requested_by", f.requester);
  if (f.subteam) q = q.eq("subteam", f.subteam);
  if (f.mine) q = q.eq("requested_by", me.id);
  if (f.ids) q = q.in("id", f.ids.length ? f.ids : ["00000000-0000-0000-0000-000000000000"]);
  if (f.q) {
    const { data: hits, error } = await sb.rpc("pur_search", { p_q: f.q });
    if (error) throw new Error(error.message);
    const ids = (hits ?? []) as string[];
    q = q.in("id", ids.length ? ids.slice(0, 300) : ["00000000-0000-0000-0000-000000000000"]);
  }
  if (f.toCheckIn) q = q.eq("check_in", true).is("received_at", null);
  if (f.method) {
    const { data: orders } = await sb.from("pur_orders").select("id").eq("method_id", f.method);
    const ids = (orders ?? []).map((o) => o.id as string);
    q = q.in("order_id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
  }
  const { data, error } = await q.order("num", { ascending: false }).limit(f.limit ?? 1000);
  if (error) throw new Error(error.message);
  return ((data ?? []) as PurRequest[]).map(normalize);
}

export async function loadRequest(sb: SB, id: string): Promise<PurRequest | null> {
  const { data } = await sb.from("pur_requests").select(REQUEST_COLS).eq("id", id).maybeSingle();
  return data ? normalize(data as PurRequest) : null;
}

/** The purchase this gift was split from, the other gifts split from it, or the gifts split from this one (0115). */
export async function loadSplits(sb: SB, r: PurRequest): Promise<PurRequest[]> {
  const root = r.split_from ?? r.id;
  const { data } = await sb.from("pur_requests").select(REQUEST_COLS).or(`id.eq.${root},split_from.eq.${root}`).neq("id", r.id).neq("status", "cancelled").order("num");
  return ((data ?? []) as PurRequest[]).map(normalize);
}

/** Packages on these orders and purchases (0116), oldest first. */
export async function loadShipments(sb: SB, orderIds: (string | null)[], requestIds: (string | null)[]): Promise<Shipment[]> {
  const ids = (xs: (string | null)[]) => Array.from(new Set(xs.filter(Boolean) as string[]));
  const o = ids(orderIds), q = ids(requestIds);
  const ors = [o.length && `order_id.in.(${o.join(",")})`, q.length && `request_id.in.(${q.join(",")})`].filter(Boolean).join(",");
  if (!ors) return [];
  const { data } = await sb.from("pur_shipments").select(SHIP_COLS).or(ors).order("created_at");
  return (data ?? []) as Shipment[];
}

export async function loadLines(sb: SB, requestIds: string[]): Promise<Line[]> {
  if (!requestIds.length) return [];
  const { data } = await sb.from("pur_lines").select("*").in("request_id", requestIds).order("sort").order("created_at");
  return ((data ?? []) as Line[]).map((l) => ({ ...l, qty: Number(l.qty), unit_price: Number(l.unit_price), qty_received: Number(l.qty_received), stocked_qty: Number(l.stocked_qty) }));
}

/** The Inventory parts these lines are linked to, by part id. Missing when this person can't open Inventory. */
export async function loadLinkedParts(sb: SB, lines: Pick<Line, "inventory_item_id">[]): Promise<Record<string, LinkedPart>> {
  const ids = Array.from(new Set(lines.map((l) => l.inventory_item_id).filter(Boolean) as string[]));
  if (!ids.length) return {};
  const { data } = await sb.from("inv_parts").select("id, code, ipn, name, pack_qty, part_no, url, price, price_on").in("id", ids);
  return Object.fromEntries(((data ?? []) as LinkedPart[]).map((p) => [p.id, { ...p, pack_qty: p.pack_qty == null ? null : Number(p.pack_qty) }]));
}

export async function canOpenInventory(sb: SB): Promise<boolean> {
  const { data } = await sb.rpc("inv_can", { want: "open_app" });
  return data === true;
}

export async function loadOrders(sb: SB, ids: (string | null)[]): Promise<Map<string, Order>> {
  const unique = Array.from(new Set(ids.filter(Boolean) as string[]));
  if (!unique.length) return new Map();
  const { data } = await sb.from("pur_orders").select("*").in("id", unique);
  return new Map(((data ?? []) as Order[]).map((o) => [o.id, {
    ...o, subtotal: Number(o.subtotal), shipping: Number(o.shipping), tax: Number(o.tax), discount: Number(o.discount), total: Number(o.total),
  }]));
}

export async function peopleNames(sb: SB, ids: (string | null | undefined)[]): Promise<Record<string, string>> {
  const unique = Array.from(new Set(ids.filter(Boolean) as string[]));
  if (!unique.length) return {};
  const { data } = await sb.from("profiles").select("id, full_name, username").in("id", unique);
  return Object.fromEntries((data ?? []).map((p) => [p.id as string, (p.full_name as string) || (p.username as string)]));
}

export async function activeMembers(sb: SB): Promise<{ id: string; label: string }[]> {
  const { data } = await sb.from("profiles").select("id, full_name, username").eq("status", "active").order("full_name");
  return (data ?? []).map((m) => ({ id: m.id as string, label: (m.full_name as string) || (m.username as string) }));
}

export interface FileRow { id: string; request_id: string | null; order_id: string | null; bucket: string; path: string; name: string; kind: string; uploaded_by: string | null; created_at: string; url?: string; receipt: Receipt | null }

export async function loadFiles(sb: SB, opts: { requestId?: string; orderId?: string | null }): Promise<FileRow[]> {
  const ors = [opts.requestId && `request_id.eq.${opts.requestId}`, opts.orderId && `order_id.eq.${opts.orderId}`].filter(Boolean).join(",");
  if (!ors) return [];
  const { data } = await sb.from("pur_files").select("*").or(ors).order("created_at");
  const rows = (data ?? []) as FileRow[];
  if (!rows.length) return rows;
  const { data: read } = await sb.from("pur_receipts").select("*").in("file_id", rows.map((r) => r.id));
  const num = (v: unknown) => (v == null ? null : Number(v));
  const receipts = new Map(((read ?? []) as Receipt[]).map((x) => [x.file_id, {
    ...x, subtotal: num(x.subtotal), shipping: num(x.shipping), discount: num(x.discount), tax: num(x.tax), total: num(x.total),
  }]));
  for (const r of rows) r.receipt = receipts.get(r.id) ?? null;
  for (const bucket of ["purchases", "finance"] as const) {
    const paths = rows.filter((r) => r.bucket === bucket).map((r) => r.path);
    if (!paths.length) continue;
    const urls = await appFileUrls(sb, bucket, paths, 600);
    for (const r of rows) if (r.bucket === bucket) r.url = urls[r.path];
  }
  return rows;
}

/** Remaining budget for a category this season, and how much a restricted fund has left. */
export async function budgetInfo(sb: SB, categoryId: string | null, season: string, fundId: string | null) {
  const [b, used, size] = await Promise.all([
    categoryId ? sb.rpc("pur_budget_left", { p_category: categoryId, p_season: season }) : Promise.resolve({ data: null }),
    fundId ? sb.rpc("pur_fund_used", { p_fund: fundId }) : Promise.resolve({ data: null }),
    fundId ? sb.rpc("pur_fund_size", { p_fund: fundId }) : Promise.resolve({ data: null }),
  ]);
  const row = (Array.isArray(b.data) ? b.data[0] : b.data) as { budget_category_id: string; budget: number; used: number } | undefined;
  return {
    budget: row ? { categoryId: row.budget_category_id, budget: Number(row.budget), used: Number(row.used) } : null,
    fund: fundId ? { used: Number(used.data ?? 0), size: size.data == null ? null : Number(size.data) } : null,
  };
}

/** Funds a request may use: open, restricted funds that allow the category (any when the allow-list is empty). */
export function fundOptions(ctx: PurContext) {
  return ctx.funds
    .filter((f) => !f.archived_at && f.restricted)
    .map((f) => ({
      id: f.id,
      label: `${f.name} (${f.season.replace("-", "–")})${f.spend_by ? ` · spend by ${f.spend_by}` : ""}`,
      allowed: f.allowed_category_ids,
    }));
}

export interface Rules { needed: number; big: boolean; signoff: boolean; over_budget: boolean; reason: string }
export async function loadRules(sb: SB, id: string): Promise<Rules | null> {
  const { data } = await sb.rpc("pur_rules", { req: id });
  const r = (Array.isArray(data) ? data[0] : data) as Rules | undefined;
  return r ?? null;
}

/** Everything the request form needs for its hints: budgets, fund balances, category ancestry. */
export async function formData(ctx: PurContext, sb: SB, season: string) {
  const [{ data: b }, { data: f }, { data: subs }, members, inventory] = await Promise.all([
    sb.rpc("pur_budget_table", { p_season: season }),
    sb.rpc("pur_fund_table"),
    sb.rpc("fin_sub_pick_list"),
    activeMembers(sb),
    canOpenInventory(sb),
  ]);
  const budgets: Record<string, { budget: number; used: number }> = {};
  for (const x of (b ?? []) as { category_id: string; budget: number; used: number }[]) budgets[x.category_id] = { budget: Number(x.budget), used: Number(x.used) };
  const fundLeft: Record<string, { used: number; size: number | null }> = {};
  for (const x of (f ?? []) as { fund_id: string; used: number; size: number | null }[]) fundLeft[x.fund_id] = { used: Number(x.used), size: x.size == null ? null : Number(x.size) };
  const categoryAncestors: Record<string, string[]> = {};
  for (const c of ctx.tree.all) categoryAncestors[c.id] = ctx.tree.path(c.id).map((x) => x.id).reverse();
  return {
    vendors: ctx.vendors,
    categories: ctx.tree.options("out"),
    funds: fundOptions(ctx),
    subteams: ctx.settings.subteams,
    emergencyLimit: ctx.settings.emergency_limit,
    smallMax: ctx.settings.small_max,
    budgets, fundLeft, categoryAncestors,
    canSubmit: ctx.can("submit"),
    subs: ((subs ?? []) as SubPick[]).map((x) => ({ ...x, amount: Number(x.amount) })),
    members, inventory,
    meId: ctx.me.id,
  };
}
