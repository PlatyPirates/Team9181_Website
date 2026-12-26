"use client";
// Reserve a part for a build: a number, or for cut stock a cut list ("4 × 22 in.") that cuts count against.
import { useEffect, useState } from "react";
import { cutsPerFull, frac, fullSize, parseLen, qty, stockUnit, type CutList, type MoveReply, type Shape } from "@/lib/inventory";
import { errMsg, rpc } from "@/lib/inventory-client";
import { useInv } from "./shell";
import { ErrorLine, Sheet, bigBtn, btnCta, inputCls, monoLabel, muted, toast } from "./ui";

export interface AllocPart {
  id: string; name: string; track_pieces: boolean; shape: Shape; size: Record<string, string | number>;
  unit: string; available: number; subteam?: string | null;
}

/** buildId set (from a build page): reserve for that build, no build picker. */
export function AllocateSheet({ part, buildId, onClose, onDone }: {
  part: AllocPart; buildId?: string; onClose: () => void; onDone: (r: MoveReply) => void;
}) {
  const { catalog } = useInv();
  const pieces = part.track_pieces;
  const sheet = part.shape === "sheet";
  const kerf = Number(catalog?.settings.kerf ?? 0.125);
  const full = fullSize(part);
  const [builds, setBuilds] = useState<{ id: string; name: string; status: string }[]>([]);
  const [build, setBuild] = useState(buildId ?? "");
  const [newName, setNewName] = useState("");
  const [mode, setMode] = useState<"cuts" | "qty">(pieces ? "cuts" : "qty");
  const [n, setN] = useState("1");
  const [count, setCount] = useState("1");
  const [len, setLen] = useState("");
  const [width, setWidth] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (buildId) return;
    rpc<{ id: string; name: string; status: string }[]>("inv_builds_view").then((b) => {
      const open = b.filter((x) => x.status === "open");
      setBuilds(open);
      setBuild(open[0]?.id ?? "new");
    }).catch(() => setBuild("new"));
  }, [buildId]);

  const cl = parseLen(len);
  const cw = sheet ? parseLen(width) : null;
  const c = Math.floor(Number(count));
  const per = mode === "cuts" ? cutsPerFull(part, cl, cw, kerf) : 0;
  const need = per > 0 && c > 0 ? Math.max(0.001, Math.round((c / per) * 1000) / 1000) : null;
  const unit = stockUnit(part) || "";
  const one = sheet ? "sheet" : "length";
  const fullLabel = full.len ? (sheet && full.width ? `${frac(full.width)} × ${frac(full.len)} in.` : `${frac(full.len)} in.`) : null;
  const tooBig = mode === "cuts" && !!cl && (!sheet || !!cw) && per === 0 && !!full.len;

  const save = async () => {
    setBusy(true); setErr(null);
    try {
      let bid = build;
      if (build === "new") bid = await rpc<string>("inv_save_build", { p_id: null, p_name: newName, p_subteam: part.subteam ?? null, p_due: null });
      if (mode === "cuts") {
        onDone(await rpc<MoveReply>("inv_allocate_cuts", { p_build: bid, p_part: part.id, p_count: c, p_len: cl, p_width: cw }));
        toast({ text: `Reserved ${c} × ${cw ? `${frac(cw)} × ` : ""}${frac(cl)} in. for the build.` });
      } else {
        onDone(await rpc<MoveReply>("inv_allocate", { p_build: bid, p_part: part.id, p_qty: Number(n) }));
        toast({ text: `Reserved ${n} for the build.` });
      }
      onClose();
    } catch (e) { setErr(errMsg(e)); setBusy(false); }
  };

  const canSave = !busy && (build !== "new" || newName.trim()) && (mode === "qty" ? Number(n) > 0 : !!need);
  return (
    <Sheet title={`Allocate · ${part.name}`} onClose={onClose}>
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (canSave) save(); }}>
        {!buildId && (
          <label className="grid gap-1"><span className={monoLabel}>Build</span>
            <select value={build} onChange={(e) => setBuild(e.target.value)} className={inputCls}>
              {builds.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              <option value="new">+ New build…</option>
            </select></label>
        )}
        {build === "new" && <input value={newName} onChange={(e) => setNewName(e.target.value)} required placeholder="Build name, e.g. Comp bot drivetrain" className={inputCls} />}

        {pieces && (
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-[color:var(--p-hint-bg)] p-1 text-sm" role="group" aria-label="How to reserve">
            {([["cuts", "Pieces to cut"], ["qty", `Full ${unit || "lengths"}`]] as const).map(([k, label]) => (
              <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)}
                className={`rounded-md px-2 py-1.5 font-semibold ${mode === k ? "bg-[color:var(--p-surface)] shadow-sm" : muted}`}>{label}</button>
            ))}
          </div>
        )}

        {mode === "cuts" ? (
          <>
            <div className={`grid gap-2 ${sheet ? "grid-cols-3" : "grid-cols-2"}`}>
              <label className="grid gap-1"><span className={monoLabel}>How many</span>
                <input type="number" min={1} max={1000} step={1} inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} className={inputCls} /></label>
              {sheet && <label className="grid gap-1"><span className={monoLabel}>Width (in.)</span>
                <input value={width} onChange={(e) => setWidth(e.target.value)} inputMode="decimal" placeholder="22" className={inputCls} required /></label>}
              <label className="grid gap-1"><span className={monoLabel}>{sheet ? "Length (in.)" : "Length each (in.)"}</span>
                <input value={len} onChange={(e) => setLen(e.target.value)} inputMode="decimal" placeholder="22" className={inputCls} required autoFocus /></label>
            </div>
            <div className="rounded-lg bg-[color:var(--p-hint-bg)] p-3 text-sm">
              {!fullLabel ? <p>Set the part&apos;s full {sheet ? "sheet size" : "length"} first (Edit part → Size).</p>
                : tooBig ? <p className="text-[color:var(--p-error-text)]">That piece doesn&apos;t fit in a full {fullLabel} {one}.</p>
                : need ? (
                  <p>{per} fit in a full {fullLabel} {one} (kerf {frac(kerf)} in.), so this reserves <b>{qty(need)} {need === 1 ? one : `${one}s`}</b>.
                    {need % 1 !== 0 && <span className={`block ${muted}`}>The rest of the last {one} stays available.</span>}
                    <span className={`block ${muted}`}>Each Cut for this build counts one piece off the list.</span></p>
                ) : <p className={muted}>Full {one}: {fullLabel}. Enter the piece size to see how much it reserves.</p>}
            </div>
          </>
        ) : (
          <label className="grid gap-1"><span className={monoLabel}>How many{unit ? ` (${unit})` : ""}</span>
            <input type="number" min={0} step="any" inputMode="decimal" value={n} onChange={(e) => setN(e.target.value)} className={inputCls} /></label>
        )}
        <p className={`text-sm ${muted}`}>{qty(part.available)}{unit ? ` ${unit}` : ""} available now.</p>
        <ErrorLine>{err}</ErrorLine>
        <button type="submit" className={`${btnCta} ${bigBtn}`} disabled={!canSave}>
          {busy ? "Saving…" : mode === "cuts" ? (need ? `Reserve ${qty(need)} ${need === 1 ? one : `${one}s`}` : "Reserve") : `Reserve ${n}`}
        </button>
      </form>
    </Sheet>
  );
}

export interface EditableAlloc extends CutList { id: string; qty: number; used_qty: number }

/** Change how much a reservation holds (or a cut list's piece count). Not below what's used or cut. */
export function EditAllocationSheet({ a, part, title, onClose, onDone }: {
  a: EditableAlloc; part: Pick<AllocPart, "shape" | "size" | "track_pieces" | "unit">; title: string;
  onClose: () => void; onDone: (r: MoveReply) => void;
}) {
  const { catalog } = useInv();
  const kerf = Number(catalog?.settings.kerf ?? 0.125);
  const cuts = !!a.cut_count;
  const [val, setVal] = useState(String(cuts ? a.cut_count : Number(a.qty)));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const v = Number(val);
  const min = cuts ? a.cut_done : Number(a.used_qty);
  const per = cuts ? cutsPerFull(part, Number(a.cut_len), a.cut_width ? Number(a.cut_width) : null, kerf) : 0;
  const one = part.shape === "sheet" ? "sheet" : "length";
  const unit = stockUnit(part);
  const ok = Number.isFinite(v) && v > 0 && v >= min && (!cuts || Number.isInteger(v));
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      onDone(await rpc<MoveReply>("inv_update_allocation", cuts ? { p_id: a.id, p_count: v } : { p_id: a.id, p_qty: v }));
      toast({ text: cuts ? `Cut list is now ${v} pieces.` : `Now reserving ${qty(v)}.` });
      onClose();
    } catch (e) { setErr(errMsg(e)); setBusy(false); }
  };
  return (
    <Sheet title={`Change reservation · ${title}`} onClose={onClose}>
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (ok && !busy) save(); }}>
        <label className="grid gap-1">
          <span className={monoLabel}>{cuts ? `Pieces of ${a.cut_width ? `${frac(a.cut_width)} × ` : ""}${frac(a.cut_len)} in.` : `Reserve${unit ? ` (${unit})` : ""}`}</span>
          <input type="number" min={Math.max(min, cuts ? 1 : 0)} step={cuts ? 1 : "any"} inputMode={cuts ? "numeric" : "decimal"}
            value={val} onChange={(e) => setVal(e.target.value)} className={inputCls} autoFocus />
        </label>
        <p className={`text-sm ${muted}`}>
          Now {cuts ? `${a.cut_count} pieces (${qty(a.qty)} ${one}s)` : qty(a.qty)}.
          {min > 0 && <> {cuts ? `${min} already cut` : `${qty(min)} already used`}, so it can&apos;t go below that.</>}
          {cuts && ok && per > 0 && <> {v} pieces reserve <b>{qty(Math.max(0.001, Math.round((v / per) * 1000) / 1000))} {one}s</b>.</>}
        </p>
        <ErrorLine>{err}</ErrorLine>
        <button type="submit" className={`${btnCta} ${bigBtn}`} disabled={!ok || busy}>{busy ? "Saving…" : "Save"}</button>
      </form>
    </Sheet>
  );
}
