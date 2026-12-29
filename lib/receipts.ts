// What we read from a receipt: shared types and checks (safe in client components).
// Table pur_receipts, see supabase/migrations/0058_receipt_reading.sql.

export interface ReceiptItem { name: string; part_no: string | null; qty: number; unit_price: number | null; amount: number | null;
  /** Not part of this purchase (something personal on the same receipt), so it isn't counted. */
  excluded?: boolean;
}

/** The parts of a receipt we keep. Payment card, loyalty and cashier details are never read out. */
export interface ReceiptFields {
  store: string | null; bought_on: string | null; order_no: string | null; invoice_no: string | null;
  subtotal: number | null; shipping: number | null; discount: number | null; tax: number | null; total: number | null;
  items: ReceiptItem[];
}

export interface Receipt extends ReceiptFields {
  file_id: string; text: string | null; updated_at: string;
  /** Someone corrected it by hand. */
  edited: boolean;
}

/** File kinds that get read into text. */
export const READ_KINDS = ["receipt", "invoice"];

const cents = (x: number) => Math.round(x * 100) / 100;
const usd = (x: number) => `$${x.toFixed(2)}`;

/** The receipt as a few lines of plain text, for searching and copying. */
export function receiptText(r: ReceiptFields): string {
  const row = (label: string, v: number | null) => (v == null ? null : `${label}: ${usd(v)}`);
  return [
    r.store, r.bought_on && `Date: ${r.bought_on}`, r.order_no && `Order or receipt #: ${r.order_no}`, r.invoice_no && `Invoice #: ${r.invoice_no}`,
    ...r.items.map((i) => `${i.qty === 1 ? "" : `${i.qty} x `}${i.name}${i.part_no ? ` [${i.part_no}]` : ""}${eachText(i) ? ` (${eachText(i)})` : ""}${i.amount == null ? "" : `: ${usd(i.amount)}`}${i.excluded ? " (not counted)" : ""}`),
    row("Subtotal", r.subtotal), row("Shipping", r.shipping), row("Discount", r.discount), row("Tax", r.tax), row("Total", r.total),
  ].filter(Boolean).join("\n");
}

/** Do the numbers on the receipt add up? null when there isn't enough to tell. */
export function addsUp(r: ReceiptFields): boolean | null {
  if (r.total == null || !r.items.length || r.items.some((i) => i.amount == null)) return null;
  const extras = (r.shipping ?? 0) + (r.tax ?? 0);
  const items = r.items.reduce((s, i) => s + (i.amount ?? 0), 0);
  // Tips and other fees only show up between the subtotal and the total.
  if (r.subtotal != null && Math.abs(cents(items) - r.subtotal) < 0.015) return true;
  // Some receipts list prices before the discount, others after it.
  return [items + extras, items + extras - (r.discount ?? 0)].some((sum) => Math.abs(cents(sum) - r.total!) < 0.015);
}

/** What the items marked "leave out" take off the receipt: their price, plus their share of the tax and of a discount on the whole receipt. */
export function leftOut(r: ReceiptFields): { items: number; tax: number; total: number } {
  const items = cents(r.items.reduce((s, i) => s + (i.excluded ? i.amount ?? 0 : 0), 0));
  if (items <= 0) return { items: 0, tax: 0, total: 0 };
  const tax = r.tax ?? 0, shipping = r.shipping ?? 0, discount = r.discount ?? 0;
  const base = r.subtotal ?? (r.total != null ? r.total - tax - shipping : r.items.reduce((s, i) => s + (i.amount ?? 0), 0));
  const share = base > 0 ? Math.min(1, items / base) : 1;
  const taxOut = cents(tax * share);
  // Nothing on it is for the purchase: shipping goes too.
  if (r.total != null && share > 0.9999) return { items, tax: taxOut, total: r.total };
  // A discount only needs splitting when it comes off after the subtotal.
  const after = r.subtotal != null && r.total != null && Math.abs(cents(r.subtotal + shipping + tax - discount) - r.total) < 0.015;
  const total = cents(items + taxOut - (after ? discount * share : 0));
  return { items, tax: taxOut, total: r.total == null ? total : Math.min(total, r.total) };
}

/** How much of the receipt is for this purchase. null when its total isn't known. */
export const countedTotal = (r: ReceiptFields): number | null => (r.total == null ? null : cents(r.total - leftOut(r).total));

/** The files that make up what was paid: the receipts, or the invoices when there are no receipts. */
export function payingFiles<T extends { kind: string }>(files: T[]): T[] {
  const receipts = files.filter((f) => f.kind === "receipt");
  return receipts.length ? receipts : files.filter((f) => f.kind === "invoice");
}

export interface ReceiptsSum {
  count: number;
  /** Receipts without a known total. They aren't in `total`. */
  unread: number;
  total: number; leftOut: number;
  /** The newest date on them. */
  boughtOn: string | null;
  /** Two of them have the same date and total, so they may be the same purchase. */
  twins: boolean;
}

/** All receipts of one purchase added up, without the items that were left out. */
export function sumReceipts(receipts: (ReceiptFields | null)[]): ReceiptsSum {
  const known = receipts.filter((r): r is ReceiptFields => r?.total != null);
  const keys = known.filter((r) => r.bought_on).map((r) => `${r.bought_on} ${r.total}`);
  return {
    count: receipts.length, unread: receipts.length - known.length,
    total: cents(known.reduce((s, r) => s + countedTotal(r)!, 0)),
    leftOut: cents(known.reduce((s, r) => s + leftOut(r).total, 0)),
    boughtOn: known.map((r) => r.bought_on).filter(Boolean).sort().at(-1) ?? null,
    twins: new Set(keys).size < keys.length,
  };
}

const plain = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/\b(inc|llc|ltd|co|corp|company|stores?|the)\b|\.com\b/g, "").replace(/[^a-z0-9]/g, "");

/** "THE HOME DEPOT #6512" is "Home Depot". */
export function sameStore(a: string, b: string): boolean {
  const x = plain(a), y = plain(b);
  if (!x || !y) return false;
  return x === y || (Math.min(x.length, y.length) >= 3 && (x.startsWith(y) || y.startsWith(x)))
    || (Math.min(x.length, y.length) >= 5 && (x.includes(y) || y.includes(x)));
}

/** "3 at $9.99 each", when there is more than one. */
export const eachText = (i: ReceiptItem): string | null => {
  const each = i.qty === 1 ? null : priceEach(i);
  return each == null ? null : `${usd(each)} each`;
};

/** Price for one, worked out from the line amount when the receipt doesn't show it. */
export const priceEach = (i: ReceiptItem): number | null =>
  i.unit_price ?? (i.amount == null || !i.qty ? null : cents(i.amount / i.qty));
