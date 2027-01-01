// Purchases: shared types, labels and small helpers (safe in client components).
// Tables live in supabase/migrations/0014_purchases.sql.

export { shortDate, todayCT, seasonLabel } from "@/lib/funding";

const USD = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Dollars and cents (purchases are small; cents matter on a receipt). */
export const money = (n: number | null | undefined) => (n == null ? "–" : USD.format(Number(n)));

export const PUR_PERMS = [
  "open_app", "view_all", "submit", "approve", "approve_big", "finance_signoff", "order", "receive", "pay_out",
  "manage_vendors", "export", "settings", "grant_access", "manage_permissions",
] as const;
export type PurPerm = (typeof PUR_PERMS)[number];

export const STATUSES = [
  "draft", "submitted", "approved", "ordered", "received", "reimbursed", "gifted", "declined", "cancelled",
] as const;
export type Status = (typeof STATUSES)[number];

/** Board columns. "approved" splits into To order (team buys), Owed to buyer (out of pocket) and Gift to confirm. */
export const COLUMNS = [
  { key: "draft", label: "Draft", color: "#64748b" },
  { key: "submitted", label: "Needs approval", color: "#b45309" },
  { key: "to_order", label: "To order", color: "#1f4e86" },
  { key: "owed", label: "Owed to buyer", color: "#7c3aed" },
  { key: "gift_check", label: "Gift to confirm", color: "#a16207" },
  { key: "ordered", label: "Ordered", color: "#0e7490" },
  { key: "received", label: "Received", color: "#2f6b3a" },
  { key: "reimbursed", label: "Paid back", color: "#2f6b3a" },
  { key: "gifted", label: "Gift to the team", color: "#a16207" },
  { key: "declined", label: "Declined", color: "#9f1d1d" },
  { key: "cancelled", label: "Cancelled", color: "#64748b" },
] as const;
export type ColumnKey = (typeof COLUMNS)[number]["key"];
export const COLUMN: Record<string, { label: string; color: string }> = Object.fromEntries(COLUMNS.map((c) => [c.key, c]));

export function columnOf(r: { status: string; pays: string; gift: boolean }): ColumnKey {
  if (r.status === "approved") return r.gift ? "gift_check" : r.pays === "person" ? "owed" : "to_order";
  return r.status as ColumnKey;
}

/** The requester or a Lead can edit a purchase until it's declined or cancelled (pur_edit checks it again). */
export const canEdit = (r: Pick<PurRequest, "requested_by" | "status">, me: { id: string; role: string }) =>
  (r.requested_by === me.id || me.role === "lead") && r.status !== "declined" && r.status !== "cancelled";
/** It's a request until it's ordered (or already paid back or gifted), then an order. */
export const editLabel = (r: Pick<PurRequest, "status" | "order_id">) =>
  r.order_id || ["ordered", "received", "reimbursed", "gifted"].includes(r.status) ? "Edit order" : "Edit request";

export const OPEN_STATUSES: Status[] = ["draft", "submitted", "approved", "ordered"];

export const PRIORITIES = [
  { key: "urgent", label: "Urgent", color: "#b91c1c", rank: 0 },
  { key: "high", label: "High", color: "#c2410c", rank: 1 },
  { key: "normal", label: "Normal", color: "#64748b", rank: 2 },
  { key: "low", label: "Low", color: "#94a3b8", rank: 3 },
] as const;
export type Priority = (typeof PRIORITIES)[number]["key"];
export const PRIORITY: Record<string, { label: string; color: string; rank: number }> = Object.fromEntries(PRIORITIES.map((p) => [p.key, p]));

export const METHOD_KINDS = [
  { key: "card", label: "Team card" },
  { key: "school_po", label: "School purchase order" },
  { key: "check", label: "Check from the team account" },
  { key: "online", label: "Online account (PayPal etc.)" },
  { key: "in_kind", label: "Donated / in-kind (no expense)" },
  { key: "other", label: "Other" },
] as const;

export const PAYOUT_METHODS = [
  { key: "zelle", label: "Zelle" },
  { key: "venmo", label: "Venmo" },
  { key: "check", label: "Check" },
  { key: "other", label: "Other" },
] as const;

export const FILE_KINDS = [
  { key: "receipt", label: "Receipt" },
  { key: "quote", label: "Quote" },
  { key: "invoice", label: "Invoice" },
  { key: "photo", label: "Photo" },
  { key: "other", label: "Other" },
] as const;

export const CONDITIONS = [
  { key: "good", label: "Good" },
  { key: "damaged", label: "Damaged" },
  { key: "wrong", label: "Wrong item" },
] as const;

export interface PurSettings {
  small_max: number;
  large_over: number;
  signoff_over_budget: boolean;
  signoff_restricted: boolean;
  overrun_pct: number;
  overrun_abs: number;
  emergency_limit: number;
  submit_mode: "everyone" | "selected";
  gift_sponsor_at: number;
  /** Receipt photos are shrunk to about this size before upload. */
  subteams: string[];
}

export interface Vendor {
  id: string; name: string; website: string | null; default_category_id: string | null; tax_exempt: boolean;
  tax_cert_path: string | null; tax_cert_expires: string | null; account_owner: string | null; preferred_method_id: string | null;
  ship_days: number | null; funder_id: string | null; notes: string | null; archived_at: string | null;
}
export const VENDOR_COLS = "id, name, website, default_category_id, tax_exempt, tax_cert_path, tax_cert_expires, account_owner, preferred_method_id, ship_days, funder_id, notes, archived_at";

export interface Method { id: string; name: string; kind: string; account_id: string | null; holder_ids: string[]; sort: number; archived_at: string | null }

export interface PurRequest {
  id: string; num: number; title: string; vendor_id: string | null; category_id: string | null; fund_id: string | null;
  subteam: string | null; priority: Priority | null; needed_by: string | null; reason: string | null; pays: "team" | "person";
  emergency: boolean; est_shipping: number; est_tax: number; est_total: number; approved_total: number | null; actual_total: number | null;
  purchased_on: string | null; status: Status; season: string | null; overrun_pending: boolean; review_pending: boolean;
  order_id: string | null; expense_id: string | null; requested_by: string | null; submitted_at: string | null; approved_at: string | null;
  received_at: string | null; closed_note: string | null; created_at: string; updated_at: string;
  // Subscriptions & Renewals (0039): a recurring purchase becomes a Finances subscription when approved.
  recurring: "none" | "subscription" | "renewal"; sub_cycle_months: number | null; sub_next_due: string | null;
  sub_auto_renew: boolean; sub_owner: string | null; sub_remind_days: number; sub_account: string | null;
  sub_manage_url: string | null; sub_renews: string | null; sub_id: string | null;
  // Gifts (0056): paid by the requester, who doesn't want it back. Always pays = "person".
  gift: boolean; gifted_at: string | null; gifted_by: string | null;
  /** Gifted subscription the team won't pay for later, so it needs no approval (0059). */
  gift_covers: boolean;
  // Out-of-pocket purchases only (0057): the items go through Receiving too. Team orders always do.
  check_in: boolean;
  /** When it should arrive (0061). Team orders keep this on the order instead. */
  expected_on: string | null;
  /** Edited after ordering: the items total before the edit, until someone approves the new one (0113). */
  edited_from: number | null;
  /** A gift that was part of another purchase (0115). They share a receipt. */
  split_from: string | null; split_est: number | null;
  /** The store's invoice number, typed in or read from the invoice (0117). */
  invoice_no: string | null;
}
export const REQUEST_COLS = "id, num, title, vendor_id, category_id, fund_id, subteam, priority, needed_by, reason, pays, emergency, est_shipping, est_tax, est_total, approved_total, actual_total, purchased_on, status, season, overrun_pending, review_pending, order_id, expense_id, requested_by, submitted_at, approved_at, received_at, closed_note, created_at, updated_at, recurring, sub_cycle_months, sub_next_due, sub_auto_renew, sub_owner, sub_remind_days, sub_account, sub_manage_url, sub_renews, sub_id, gift, gifted_at, gifted_by, gift_covers, check_in, expected_on, edited_from, split_from, split_est, invoice_no";

/** What one person has given (pur_my_gifts), and their answer about being listed as a sponsor. */
export type GiftListing = "asked" | "published" | "no" | "removed";
export interface MyGifts { total: number; gifts: number; sponsor_at: number; listing: GiftListing | null; display_name: string | null }
/** The gift card is a thank-you, not a scoreboard: it stays hidden until someone is close to the sponsor amount ($900 of $1,000), or is being listed. */
export const showGiftCard = (g: MyGifts) => g.total >= g.sponsor_at * 0.9 || g.listing === "asked" || g.listing === "published";
export const GIFT_LISTINGS: Record<GiftListing, string> = {
  asked: "Asked to be listed", published: "On the Sponsors page", no: "Prefers not to be listed", removed: "Not listed",
};

export interface Line {
  id: string; request_id: string; sort: number; name: string; part_no: string | null; url: string | null; qty: number; unit_price: number;
  qty_received: number; condition: "good" | "damaged" | "wrong" | null; received_by: string | null; received_at: string | null;
  receive_note: string | null;
  // Inventory (0057): the linked part, and how many of these are already in its stock.
  inventory_item_id: string | null; stocked_qty: number;
  /** Only when this item arrives on a different day than the rest (0061). */
  expected_on: string | null;
}

/** The Inventory part a line is linked to. code is "" when this person can't open Inventory. */
export interface LinkedPart {
  id: string; code: string; ipn: string | null; name: string; pack_qty: number | null;
  /** What linking fills a request line in with. Price is for one unit, not one pack. */
  part_no?: string | null; url?: string | null; price?: number | null; price_on?: string | null;
}
/** What one costs to buy: Inventory keeps the price per unit, and a part sold in packs is bought by the pack. Null = no price known. */
export const buyPrice = (p: LinkedPart) => (Number(p.price) > 0 ? Math.round(Number(p.price) * (p.pack_qty || 1) * 100) / 100 : null);
/** A part that may be the same thing as a request line (pur_part_suggest). */
export interface PartHit extends LinkedPart { size_line: string | null; on_hand: number; unit: string | null; match: "exact" | "starts" | "name" }

/** Statuses an out-of-pocket purchase can be checked in at. Its status is about the money, so it doesn't change. */
export const CHECK_IN_STATUSES: Status[] = ["approved", "reimbursed", "gifted"];
/** Can this purchase's items be checked in right now? */
export const receivableNow = (r: Pick<PurRequest, "pays" | "status" | "check_in">) =>
  r.pays === "person" ? r.check_in && CHECK_IN_STATUSES.includes(r.status) : r.status === "ordered" || r.status === "received";

export interface Order {
  id: string; vendor_id: string | null; method_id: string | null; placed_on: string; order_no: string | null; po_no: string | null;
  subtotal: number; shipping: number; tax: number; discount: number; total: number; tracking_url: string | null; expected_on: string | null;
  notes: string | null; placed_by: string | null;
}

/** The date for the whole purchase: the order's, or the purchase's own when someone paid out of pocket. */
export const wholeArrival = (r: Pick<PurRequest, "expected_on" | "pays">, o: Pick<Order, "expected_on"> | null | undefined) => (o && r.pays === "team" ? o.expected_on : r.expected_on);
/** The next day something that hasn't arrived yet is expected. */
export const nextArrival = (lines: Pick<Line, "qty" | "qty_received" | "expected_on">[], whole: string | null): string | null =>
  lines.filter((l) => l.qty_received < l.qty).map((l) => l.expected_on ?? whole).filter(Boolean).sort()[0] ?? null;

export const ref = (num: number) => `P-${String(num).padStart(4, "0")}`;

/** The money that matters right now: actual when known, else approved, else the estimate. */
export const bestTotal = (r: Pick<PurRequest, "actual_total" | "approved_total" | "est_total">) =>
  Number(r.actual_total ?? r.approved_total ?? r.est_total ?? 0);

export const lineTotal = (l: { qty: number; unit_price: number }) => Math.round(Number(l.qty) * Number(l.unit_price) * 100) / 100;

/** Sort open work: urgent first, then soonest needed-by, then oldest. */
export function workOrder(a: PurRequest, b: PurRequest): number {
  const pa = a.priority ? PRIORITY[a.priority]!.rank : 2, pb = b.priority ? PRIORITY[b.priority]!.rank : 2;
  if (pa !== pb) return pa - pb;
  const da = a.needed_by ?? "9999", db = b.needed_by ?? "9999";
  if (da !== db) return da.localeCompare(db);
  return a.created_at.localeCompare(b.created_at);
}

export const isLate = (r: Pick<PurRequest, "needed_by" | "status">, today: string) =>
  !!r.needed_by && r.needed_by < today && (OPEN_STATUSES as string[]).includes(r.status);

export function vendorUrl(site: string | null): string | null {
  if (!site) return null;
  return /^https?:\/\//i.test(site) ? site : `https://${site}`;
}

// ---------------------------------------------------------------- price history (0015_purchase_prices.sql)

/** One past price for a part or a similar item (pur_price_lookup). */
export interface PricePoint {
  line_id: string; request_id: string; num: number; title: string; item: string; part_no: string | null;
  unit_price: number; qty: number; vendor_id: string | null; vendor_name: string | null; bought_on: string;
  kind: "bought" | "quote"; match: "part" | "name"; score: number;
}
/** Per line of one request: last and lowest price paid before (pur_line_history). */
export interface LineHistory {
  line_id: string; n: number; last_price: number | null; last_vendor: string | null; last_on: string | null;
  last_num: number | null; last_request: string | null; low_price: number | null; low_vendor: string | null; match: "part" | "name" | null;
}
/** One item bought at a vendor (pur_vendor_items). */
export interface VendorItem {
  item: string; part_no: string | null; last_price: number; low_price: number; high_price: number;
  times: number; total_qty: number; last_on: string; last_request: string;
}

/** Last and lowest bought price from a lookup, preferring part-number hits over similar names. */
export function priceSummary(points: PricePoint[]) {
  const bought = points.filter((p) => p.kind === "bought");
  const best = bought.some((p) => p.match === "part") ? bought.filter((p) => p.match === "part") : bought;
  const last = [...best].sort((a, b) => b.bought_on.localeCompare(a.bought_on) || b.num - a.num)[0] ?? null;
  const low = [...best].sort((a, b) => a.unit_price - b.unit_price || b.bought_on.localeCompare(a.bought_on))[0] ?? null;
  const quote = last ? null : points.find((p) => p.kind === "quote") ?? null;
  return { last, low, quote, n: best.length, similar: !!last && last.match === "name" };
}

/** "+18%" / "−5%" / "same" versus an earlier price; null when there is nothing to compare. */
export function priceChange(now: number, before: number | null | undefined) {
  if (before == null || !(before > 0) || !(now > 0)) return null;
  const pct = Math.round(((now - before) / before) * 100);
  return { pct, label: pct === 0 ? "same as last time" : `${pct > 0 ? "+" : "−"}${Math.abs(pct)}% vs last time` };
}
