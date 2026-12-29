"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { qty, type PartRow } from "@/lib/inventory";
import { errMsg, rpc } from "@/lib/inventory-client";
import type { PartHit } from "@/lib/purchases";
import { ErrorLine, Sheet, inputCls, muted } from "./ui";

export interface LinkableLine { id: string; name: string; part_no: string | null; qty: number; qty_received: number; condition: string | null }
type Row = { id: string; name: string; sub: string; best?: boolean };

/** Pick the Inventory part for a Purchases line. If it already arrived, linking adds its stock right away. */
export function LinkSheet({ line, checkInOff, onClose, onDone }: {
  line: LinkableLine; checkInOff?: boolean; onClose: () => void; onDone: () => void;
}) {
  const [q, setQ] = useState(line.part_no || line.name);
  const [best, setBest] = useState<Row[]>([]);
  const [hits, setHits] = useState<Row[]>([]);
  const [counted, setCounted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const arrived = line.qty_received > 0 && (line.condition ?? "good") === "good";

  useEffect(() => {
    rpc<PartHit[]>("pur_part_suggest", { p_part: line.part_no ?? "", p_name: line.name })
      .then((r) => setBest((r ?? []).map((h) => ({ id: h.id, name: h.name, sub: h.size_line || h.ipn || h.code, best: h.match === "exact" })))).catch(() => {});
  }, [line.part_no, line.name]);
  useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(() => rpc<PartRow[]>("inv_search", { q, lim: 10 })
      .then((r) => setHits((r ?? []).map((h) => ({ id: h.id, name: h.name, sub: h.size_line || h.code })))).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q]);
  // The suggestions are for this line, so they go away once someone types their own search.
  const suggested = q === (line.part_no || line.name) ? best : [];
  const rows = [...suggested, ...hits.filter((h) => !suggested.some((b) => b.id === h.id))];

  const link = async (id: string) => {
    setBusy(true); setErr(null);
    try { await rpc("inv_link_line", { p_line: line.id, p_part: id, p_add: !(arrived && counted) }); onDone(); }
    catch (e) { setErr(errMsg(e)); setBusy(false); }
  };

  return (
    <Sheet title="Link to an Inventory part" onClose={onClose}>
      {arrived ? (
        <div className="mb-3 text-sm">
          <p className={muted}>{qty(line.qty_received)} already arrived. Linking adds {qty(line.qty_received)} × pack size to the part&apos;s stock now.</p>
          <label className="mt-2 flex items-start gap-2 text-[color:var(--p-text)]">
            <input type="checkbox" checked={counted} onChange={(e) => setCounted(e.target.checked)} className="mt-1" />
            <span>Someone already counted these in Inventory, so don&apos;t add them again.</span>
          </label>
        </div>
      ) : (
        <p className={`mb-2 text-sm ${muted}`}>
          {checkInOff
            ? "This was bought by a member and isn't being checked in, so linking alone won't change the stock. Turn on “Check these items in” on the purchase first."
            : <>When it&apos;s received in Purchases, {qty(line.qty)} × pack size is added to this part&apos;s stock.</>}
        </p>
      )}
      <input value={q} onChange={(e) => setQ(e.target.value)} className={inputCls} aria-label="Search parts" />
      <div className="mt-2 grid">
        {rows.map((h) => (
          <button key={h.id} type="button" disabled={busy} onClick={() => link(h.id)}
            className="rounded px-2 py-2 text-left text-sm hover:bg-[color:var(--p-hint-bg)] disabled:opacity-60">
            <b>{h.name}</b> <span className={muted}>{h.sub}{h.best ? " · same part number" : ""}</span>
          </button>
        ))}
      </div>
      <ErrorLine>{err}</ErrorLine>
      <p className={`mt-2 text-sm ${muted}`}>Not in Inventory yet? <Link href={`/portal/inventory/new?line=${line.id}&name=${encodeURIComponent(line.name)}`} className="underline">Create the part</Link>. It gets linked to this item when you save it.</p>
    </Sheet>
  );
}
