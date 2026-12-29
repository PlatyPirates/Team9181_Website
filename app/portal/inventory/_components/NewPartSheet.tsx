"use client";
import Link from "next/link";
import { useState } from "react";
import { PIECE_SHAPES, qty, treeOrder } from "@/lib/inventory";
import { errMsg, rpc, sb } from "@/lib/inventory-client";
import type { LinkableLine } from "./LinkSheet";
import { useInv } from "./shell";
import { ErrorLine, Sheet, btnCta, btnGhost, inputCls, monoLabel, muted } from "./ui";

/** Turn a purchased item that Inventory doesn't have yet into a part, and link it. Whatever already arrived goes into stock right away. */
export function NewPartSheet({ line, vendorId, checkInOff, onClose, onDone }: {
  line: LinkableLine & { url: string | null; unit_price: number }; vendorId: string | null; checkInOff?: boolean;
  onClose: () => void; onDone: (part: string) => void;
}) {
  const { catalog } = useInv();
  const [name, setName] = useState(line.name);
  const [cat, setCat] = useState("");
  const [loc, setLoc] = useState("");
  const [pack, setPack] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Set once the part exists, so trying again after a failed link doesn't create it twice.
  const [made, setMade] = useState<string | null>(null);
  const per = pack.trim() === "" ? 1 : Number(pack);
  const arrived = (line.condition ?? "good") === "good" ? Number(line.qty_received) : 0;

  const shape = catalog?.categories.find((x) => x.id === cat)?.default_shape;

  const save = async () => {
    setBusy(true); setErr(null);
    try {
      if (!(Number.isInteger(per) && per > 0)) throw new Error("Pieces in each one ordered has to be a whole number, 1 or more.");
      let code = made;
      if (!code) {
        const c = catalog?.categories.find((x) => x.id === cat);
        code = await rpc<string>("inv_save_part", { p_id: null, p: {
          name: name.trim(), category_id: cat, shape: c?.default_shape ?? "none", subteam: c?.subteam ?? null, default_location_id: loc || null,
          part_no: line.part_no || null, vendor_id: vendorId, url: line.url || null, pack_qty: pack.trim() === "" ? null : per,
          price: line.unit_price > 0 ? Math.round((line.unit_price / per) * 10000) / 10000 : null,
        } });
        setMade(code);
      }
      const { data, error } = await sb().from("inv_parts").select("id").eq("code", code).single();
      if (error) throw error;
      await rpc("inv_link_line", { p_line: line.id, p_part: data.id, p_add: true });
      onDone(name.trim());
    } catch (e) { setErr(errMsg(e)); setBusy(false); }
  };

  return (
    <Sheet title="Add to Inventory" onClose={onClose}>
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <label className="grid gap-1"><span className={monoLabel}>Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} required disabled={!!made} className={inputCls} /></label>
        <label className="grid gap-1"><span className={monoLabel}>Category</span>
          <select value={cat} onChange={(e) => setCat(e.target.value)} required disabled={!!made} className={inputCls}>
            <option value="">Pick a category</option>
            {treeOrder(catalog?.categories ?? []).map((c) => <option key={c.id} value={c.id}>{"  ".repeat(c.depth)}{c.icon ? `${c.icon} ` : ""}{c.name}</option>)}
          </select>
          {shape && PIECE_SHAPES.includes(shape) && <span className={`text-xs ${muted}`}>These are usually tracked by size. Pick “Fill in more details” to enter it.</span>}</label>
        <label className="grid gap-1"><span className={monoLabel}>Where it&apos;s kept</span>
          <select value={loc} onChange={(e) => setLoc(e.target.value)} disabled={!!made} className={inputCls}>
            <option value="">Receiving shelf for now</option>
            {treeOrder(catalog?.locations ?? []).map((l) => <option key={l.id} value={l.id}>{"  ".repeat(l.depth)}{l.code} · {l.name}</option>)}
          </select></label>
        <label className="grid gap-1"><span className={monoLabel}>Pieces in each one ordered</span>
          <input value={pack} onChange={(e) => setPack(e.target.value)} inputMode="decimal" placeholder="1" disabled={!!made} className={inputCls} />
          <span className={`text-xs ${muted}`}>For a bag of 100 screws, type 100.</span></label>
        <p className={`text-sm ${muted}`}>
          {arrived > 0 ? `${qty(arrived * (per > 0 ? per : 1))} will be added to stock now.` : checkInOff
            ? "These items aren't being checked in, so the stock starts at 0."
            : "The stock starts at 0 and goes up when the item is received."}
          {" "}The vendor, part number, link and price come from the purchase.
        </p>
        <ErrorLine>{err && made ? `The part is saved as ${made}, but it isn't linked to this item yet. ${err}` : err}</ErrorLine>
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy} className={btnCta}>{busy ? "Saving…" : made ? "Try linking again" : "Add part"}</button>
          {!made && <Link href={newPartHref(line)} className={btnGhost}>Fill in more details</Link>}
        </div>
      </form>
    </Sheet>
  );
}

/** The full New part form, filled in from a purchased item and linked to it when saved. */
export const newPartHref = (line: { id: string; name: string }) => `/portal/inventory/new?line=${line.id}&name=${encodeURIComponent(line.name)}`;
