"use client";
import { useState } from "react";
import type { ReceiptFields } from "@/lib/receipts";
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

/** Fix what was read from a receipt, or type it in when it couldn't be read. */
export function ReceiptEdit({ start, onSave, onClose }: { start: ReceiptFields | null; onSave: (f: ReceiptFields) => Promise<string | null>; onClose: () => void }) {
  const [head, setHead] = useState({ store: start?.store ?? "", bought_on: start?.bought_on ?? "", order_no: start?.order_no ?? "" });
  const [sums, setSums] = useState(() => Object.fromEntries(AMOUNTS.map(([k]) => [k, show(start?.[k])])) as Record<(typeof AMOUNTS)[number][0], string>);
  const row = (i?: ReceiptFields["items"][number]) => ({ key: ++keys, from: i ?? null, name: i?.name ?? "", part_no: i?.part_no ?? "", qty: String(i?.qty ?? 1), amount: show(i?.amount) });
  const [rows, setRows] = useState(() => (start?.items.length ? start.items.map(row) : [row()]));
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const setRow = (key: number, patch: Partial<(typeof rows)[number]>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  async function save() {
    const out: ReceiptFields = {
      store: head.store.trim() || null, bought_on: head.bought_on || null, order_no: head.order_no.trim() || null,
      subtotal: null, shipping: null, discount: null, tax: null, total: null, items: [],
    };
    for (const [k, label] of AMOUNTS) {
      const v = amount(sums[k]);
      if (v === undefined) { setMsg(`${label} should be an amount, like 12.50.`); return; }
      out[k] = v;
    }
    for (const r of rows) {
      const name = r.name.trim();
      if (!name && !r.amount.trim() && !r.part_no.trim()) continue;
      const v = amount(r.amount), qty = Number(r.qty || 1);
      if (!name) { setMsg("Every item needs a name."); return; }
      if (v === undefined) { setMsg(`The amount for ${name} should look like 12.50.`); return; }
      if (!(qty > 0 && qty < 1e6)) { setMsg(`Check the quantity for ${name}.`); return; }
      const same = r.from && r.from.qty === qty && r.from.amount === v;
      out.items.push({ name, part_no: r.part_no.trim() || null, qty, unit_price: same ? r.from!.unit_price : null, amount: v });
    }
    if (!out.store && out.total == null && !out.items.length) { setMsg("Fill in at least the store, the total or an item."); return; }
    setBusy(true); setMsg(null);
    const error = await onSave(out).catch(() => "Couldn't save it. Try again.");
    setBusy(false);
    if (error) setMsg(error); else onClose();
  }

  return (
    <div className="mt-1.5 grid gap-3 rounded-lg border border-[color:var(--p-border)] p-3" role="group" aria-label="Receipt text">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Store"><input value={head.store} maxLength={120} onChange={(e) => setHead({ ...head, store: e.target.value })} className={inputCls} /></Field>
        <Field label="Date"><input type="date" value={head.bought_on} onChange={(e) => setHead({ ...head, bought_on: e.target.value })} className={inputCls} /></Field>
        <Field label="Order or receipt #"><input value={head.order_no} maxLength={80} onChange={(e) => setHead({ ...head, order_no: e.target.value })} className={inputCls} /></Field>
      </div>
      <fieldset className="grid gap-2">
        <legend className={`mb-1 text-xs ${muted}`}>Items. The amount is for the whole line, not for one.</legend>
        {rows.map((r) => (
          <div key={r.key} className="grid grid-cols-[4rem_1fr_auto] gap-1.5 border-b border-[color:var(--p-border)] pb-2 sm:grid-cols-[4rem_1fr_9rem_6rem_auto] sm:border-0 sm:pb-0">
            <input value={r.name} maxLength={200} onChange={(e) => setRow(r.key, { name: e.target.value })} aria-label="Item" placeholder="Item" className={`${inputCls} col-span-3 sm:order-2 sm:col-span-1`} />
            <input value={r.qty} inputMode="decimal" onChange={(e) => setRow(r.key, { qty: e.target.value })} aria-label="Quantity" placeholder="Qty" className={`${inputCls} sm:order-1`} />
            <input value={r.amount} inputMode="decimal" onChange={(e) => setRow(r.key, { amount: e.target.value })} aria-label="Line amount" placeholder="0.00" className={`${inputCls} text-right sm:order-4`} />
            <button type="button" className={`${btnSmall} sm:order-5`} aria-label={`Remove ${r.name || "item"}`} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>Remove</button>
            <input value={r.part_no} maxLength={80} onChange={(e) => setRow(r.key, { part_no: e.target.value })} aria-label="Part number" placeholder="Part # (optional)" className={`${inputCls} col-span-3 sm:order-3 sm:col-span-1`} />
          </div>
        ))}
        <div><button type="button" className={btnSmall} onClick={() => setRows((rs) => [...rs, row()])}>Add an item</button></div>
      </fieldset>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {AMOUNTS.map(([k, label]) => (
          <Field key={k} label={label}><input value={sums[k]} inputMode="decimal" placeholder="0.00" onChange={(e) => setSums({ ...sums, [k]: e.target.value })} className={`${inputCls} text-right`} /></Field>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btnGhost} disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
        <button type="button" className={btnSmall} disabled={busy} onClick={onClose}>Cancel</button>
        {msg && <span className="text-xs text-[color:var(--p-error-text)]" role="alert">{msg}</span>}
      </div>
    </div>
  );
}
