"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { lineTotal, money, type Line } from "@/lib/purchases";
import { giftItems } from "../actions";
import { btnCta, inputBase, muted } from "./ui";

/** Under the items: pick some of them (or some of a quantity) to give to the team, with their share of shipping and tax. */
export function GiftPart({ id, lines, extra, offering }: {
  id: string; lines: Pick<Line, "id" | "name" | "qty" | "unit_price" | "qty_received">[]; extra: number;
  /** A team purchase that isn't bought yet: whoever clicks will buy the items themselves. */
  offering: boolean;
}) {
  const [pick, setPick] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const items = lines.filter((l) => pick[l.id] != null).map((l) => ({ id: l.id, qty: Number(pick[l.id]), line: l }));
  const bad = items.some((i) => !(i.qty > 0) || i.qty > i.line.qty);
  const all = lines.reduce((s, l) => s + lineTotal(l), 0), picked = items.reduce((s, i) => s + (bad ? 0 : i.qty * i.line.unit_price), 0);
  const everything = !bad && items.length === lines.length && items.every((i) => i.qty === i.line.qty);
  const share = all > 0 ? Math.round((extra * picked / all) * 100) / 100 : 0;
  const run = () => start(async () => {
    const r = await giftItems(id, items.map(({ id, qty }) => ({ id, qty })));
    if (r.error) setMsg(r.error); else if (r.id) router.push(`/portal/purchases/${r.id}`);
  });
  return (
    <details className="mt-4 border-t border-[color:var(--p-border)] pt-3">
      <summary className="cursor-pointer text-sm text-[color:var(--p-accent)] underline">Gift some of these items</summary>
      <p className={`mt-2 text-sm ${muted}`}>
        {offering ? "Tick what you'll buy yourself as a gift to the team." : "Tick what doesn't need to be paid back."} It moves to its own purchase, and the rest stays here.
      </p>
      <ul className="mt-2 grid gap-1.5 text-sm">
        {lines.map((l) => {
          const on = pick[l.id] != null;
          return (
            <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <label className="flex min-w-0 items-center gap-2">
                <input type="checkbox" checked={on} onChange={() => setPick((p) => { const n = { ...p }; if (on) delete n[l.id]; else n[l.id] = String(l.qty); return n; })} />
                <span className="min-w-0 break-words">{l.name}</span>
              </label>
              {on && l.qty > 1 && l.qty_received === 0
                ? <span className={`flex items-center gap-1.5 ${muted}`}><input value={pick[l.id]} onChange={(e) => setPick((p) => ({ ...p, [l.id]: e.target.value }))} inputMode="decimal" className={`${inputBase} w-16 py-0.5 text-xs`} aria-label={`How many ${l.name} to gift`} /> of {l.qty}</span>
                : <span className={muted}>{l.qty} × {money(l.unit_price)}</span>}
            </li>
          );
        })}
      </ul>
      {items.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
          <span role="status">
            {bad ? "Check how many of each to gift." : everything ? "That's everything. To gift the whole purchase, change who pays in Edit."
              : <>Gift: <b className="font-mono tabular-nums">{money(picked + share)}</b>{share > 0 && ` (includes ${money(share)} of the shipping and tax)`}</>}
          </span>
          <button type="button" className={btnCta} disabled={pending || bad || everything} onClick={run}>{pending ? "Moving…" : "Gift these items"}</button>
        </div>
      )}
      {msg && <p className="mt-2 text-xs text-[color:var(--p-error-text)]" role="alert">{msg}</p>}
    </details>
  );
}
