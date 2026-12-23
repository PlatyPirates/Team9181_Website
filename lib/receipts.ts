// What we read from a receipt: shared types and checks (safe in client components).
// Table pur_receipts, see supabase/migrations/0058_receipt_reading.sql.

export interface ReceiptItem { name: string; part_no: string | null; qty: number; unit_price: number | null; amount: number | null }

/** The parts of a receipt we keep. Payment card, loyalty and cashier details are never read out. */
export interface ReceiptFields {
  store: string | null; bought_on: string | null; order_no: string | null;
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
    r.store, r.bought_on && `Date: ${r.bought_on}`, r.order_no && `Order or receipt #: ${r.order_no}`,
    ...r.items.map((i) => `${i.qty === 1 ? "" : `${i.qty} x `}${i.name}${i.part_no ? ` [${i.part_no}]` : ""}${i.amount == null ? "" : `: ${usd(i.amount)}`}`),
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

const plain = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/\b(inc|llc|ltd|co|corp|company|stores?|the)\b|\.com\b/g, "").replace(/[^a-z0-9]/g, "");

/** "THE HOME DEPOT #6512" is "Home Depot". */
export function sameStore(a: string, b: string): boolean {
  const x = plain(a), y = plain(b);
  if (!x || !y) return false;
  return x === y || (Math.min(x.length, y.length) >= 3 && (x.startsWith(y) || y.startsWith(x)))
    || (Math.min(x.length, y.length) >= 5 && (x.includes(y) || y.includes(x)));
}

/** Price for one, worked out from the line amount when the receipt doesn't show it. */
export const priceEach = (i: ReceiptItem): number | null =>
  i.unit_price ?? (i.amount == null || !i.qty ? null : cents(i.amount / i.qty));
