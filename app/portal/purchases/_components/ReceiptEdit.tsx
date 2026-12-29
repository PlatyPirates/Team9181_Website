"use client";
import { useState } from "react";
import { money } from "@/lib/purchases";
import { countedTotal, leftOut, priceEach, type ReceiptFields } from "@/lib/receipts";
import { btnGhost, btnSmall, Field, inputCls, muted } from "@/app/portal/sponsors/_components/ui";

const AMOUNTS = [["subtotal", "Subtotal"], ["shipping", "Shipping"], ["discount", "Discount"], ["tax", "Tax"], ["total", "Total"]] as const;
const show = (v: number | null | undefined) => (v == null ? "" : v.toFixed(2));
let keys = 0;

/** "$1,234.50" is 1234.5, empty is null, and anything else is undefined. */
function amount(s: string): number | null | undefined {
  const t = s.replace(/[$,\s]/g, "");
  if (!t) return null;
  return /^-?(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(t) && Math.abs(+t) < 1e7 ? +t : undefined;
}

/** Fix what was read from a receipt, leave out items that aren't for this purchase, or type it in when it couldn't be read. */
export function ReceiptEdit({ start, onSave, onClose }: { start: ReceiptFields | null; onSave: (f: ReceiptFields) => Promise<string | null>; onClose: () => void }) {
  const [head, setHead] = useState({ store: start?.store ?? "", bought_on: start?.bought_on ?? "", order_no: start?.order_no ?? "", invoice_no: start?.invoice_no ?? "" });
  const [sums, setSums] = useState(() => Object.fromEntries(AMOUNTS.map(([k]) => [k, show(start?.[k])])) as Record<(typeof AMOUNTS)[number][0], string>);
  const row = (i?: ReceiptFields["items"][number]) => ({ key: ++keys, name: i?.name ?? "", part_no: i?.part_no ?? "", qty: String(i?.qty ?? 1), each: show(i && priceEach(i)), amount: show(i?.amount), excluded: !!i?.excluded });
  const [rows, setRows] = useState(() => (start?.items.length ? start.items.map(row) : [row()]));
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const setRow = (key: number, patch: Partial<(typeof rows)[number]>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  // The line amount is what was paid, so a new quantity or amount changes the price each, and a new price each changes the amount.
  const setNumbers = (r: (typeof rows)[number], patch: { qty?: string; each?: string; amount?: string }) => {
    const x = { ...r, ...patch }, qty = Number(x.qty), each = amount(x.each), line = amount(x.amount);
    if (qty > 0) {
      if (patch.each !== undefined || line == null) { if (each != null) x.amount = show(Math.round(each * qty * 100) / 100); }
      else x.each = show(Math.round((line / qty) * 100) / 100);
    }
    setRow(r.key, x);
  };

  /** The form as it stands, or what's wrong with it. */
  function entered(): ReceiptFields | string {
    const out: ReceiptFields = {
      store: head.store.trim() || null, bought_on: head.bought_on || null, order_no: head.order_no.trim() || null, invoice_no: head.invoice_no.trim() || null,
      subtotal: null, shipping: null, discount: null, tax: null, total: null, items: [],
    };
    for (const [k, label] of AMOUNTS) {
      const v = amount(sums[k]);
      if (v === undefined) return `${label} should be an amount, like 12.50.`;
      out[k] = v;
    }
    for (const r of rows) {
      const name = r.name.trim();
      if (!name && !r.amount.trim() && !r.part_no.trim()) continue;
      const v = amount(r.amount), each = amount(r.each), qty = Number(r.qty || 1);
      if (!name) return "Every item needs a name.";
      if (v === undefined) return `The amount for ${name} should look like 12.50.`;
      if (each === undefined) return `The price each for ${name} should look like 12.50.`;
      if (!(qty > 0 && qty < 1e6)) return `Check the quantity for ${name}.`;
      if (r.excluded && v == null) return `Enter the amount for ${name}, so it can be left out.`;
      out.items.push({ name, part_no: r.part_no.trim() || null, qty, unit_price: each, amount: v, ...(r.excluded && { excluded: true }) });
    }
    if (!out.store && out.total == null && !out.items.length) return "Fill in at least the store, the total or an item.";
    if (out.total == null && out.items.some((i) => i.excluded)) return "Enter the receipt's total, so the rest can be worked out.";
    return out;
  }

  async function save() {
    const out = entered();
    if (typeof out === "string") { setMsg(out); return; }
    setBusy(true); setMsg(null);
    const error = await onSave(out).catch(() => "Couldn't save it. Try again.");
    setBusy(false);
    if (error) setMsg(error); else onClose();
  }

  const now = rows.some((r) => r.excluded) ? entered() : null;
  const out = now && typeof now !== "string" ? leftOut(now) : null;

  return (
    <div className="mt-1.5 grid gap-3 rounded-lg border border-[color:var(--p-border)] p-3" role="group" aria-label="Receipt text">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Store"><input value={head.store} maxLength={120} onChange={(e) => setHead({ ...head, store: e.target.value })} className={inputCls} /></Field>
        <Field label="Date"><input type="date" value={head.bought_on} onChange={(e) => setHead({ ...head, bought_on: e.target.value })} className={inputCls} /></Field>
        <Field label="Order or receipt #"><input value={head.order_no} maxLength={80} onChange={(e) => setHead({ ...head, order_no: e.target.value })} className={inputCls} /></Field>
        <Field label="Invoice # (optional)"><input value={head.invoice_no} maxLength={80} onChange={(e) => setHead({ ...head, invoice_no: e.target.value })} className={inputCls} /></Field>
      </div>
      <fieldset className="grid gap-2">
        <legend className={`mb-1 text-xs ${muted}`}>Items: quantity, price each, and the total for the line. Change one and the others follow. Tick &ldquo;Leave out&rdquo; on anything that isn&apos;t part of this purchase; its share of the tax is left out too.</legend>
        <div aria-hidden className={`hidden gap-1.5 text-xs sm:grid sm:grid-cols-[4rem_1fr_8rem_5.5rem_5.5rem_9.5rem] ${muted}`}><span>Qty</span><span>Item</span><span>Part #</span><span className="text-right">Each</span><span className="text-right">Total</span><span /></div>
        {rows.map((r) => (
          <div key={r.key} className="grid grid-cols-[4rem_1fr_1fr_auto] items-end gap-1.5 border-b border-[color:var(--p-border)] pb-2 sm:grid-cols-[4rem_1fr_8rem_5.5rem_5.5rem_auto_auto] sm:border-0 sm:pb-0">
            <input value={r.name} maxLength={200} onChange={(e) => setRow(r.key, { name: e.target.value })} aria-label="Item" placeholder="Item" className={`${inputCls} col-span-4 sm:order-2 sm:col-span-1`} />
            <input value={r.qty} inputMode="decimal" onChange={(e) => setNumbers(r, { qty: e.target.value })} aria-label="Quantity" placeholder="Qty" className={`${inputCls} sm:order-1`} />
            <input value={r.each} inputMode="decimal" onChange={(e) => setNumbers(r, { each: e.target.value })} aria-label="Price each" title="Price each" placeholder="Each" className={`${inputCls} text-right sm:order-4`} />
            <input value={r.amount} inputMode="decimal" onChange={(e) => setNumbers(r, { amount: e.target.value })} aria-label="Line total" title="Line total" placeholder="Total" className={`${inputCls} text-right sm:order-5`} />
            <button type="button" className={`${btnSmall} self-center sm:order-7`} aria-label={`Remove ${r.name || "item"}`} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>Remove</button>
            <input value={r.part_no} maxLength={80} onChange={(e) => setRow(r.key, { part_no: e.target.value })} aria-label="Part number" placeholder="Part # (optional)" className={`${inputCls} col-span-4 sm:order-3 sm:col-span-1`} />
            <label className="col-span-4 flex items-center gap-1.5 self-center text-xs text-[color:var(--p-text)] sm:order-6 sm:col-span-1">
              <input type="checkbox" checked={r.excluded} onChange={(e) => setRow(r.key, { excluded: e.target.checked })} aria-label={`Leave out ${r.name || "item"}`} /> Leave out
            </label>
          </div>
        ))}
        <div><button type="button" className={btnSmall} onClick={() => setRows((rs) => [...rs, row()])}>Add an item</button></div>
      </fieldset>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {AMOUNTS.map(([k, label]) => (
          <Field key={k} label={label}><input value={sums[k]} inputMode="decimal" placeholder="0.00" onChange={(e) => setSums({ ...sums, [k]: e.target.value })} className={`${inputCls} text-right`} /></Field>
        ))}
      </div>
      {out && out.total > 0 && <p className={`text-xs ${muted}`} role="status">Leaves out {money(out.total)}{out.tax > 0 ? ` (${money(out.tax)} of it tax)` : ""}, so {money(countedTotal(now as ReceiptFields))} counts toward this purchase.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btnGhost} disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
        <button type="button" className={btnSmall} disabled={busy} onClick={onClose}>Cancel</button>
        {msg && <span className="text-xs text-[color:var(--p-error-text)]" role="alert">{msg}</span>}
      </div>
    </div>
  );
}
