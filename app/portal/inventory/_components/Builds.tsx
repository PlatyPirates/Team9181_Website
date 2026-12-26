"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { money, shortDate, type CutList, type Shape } from "@/lib/inventory";
import { errMsg, rpc } from "@/lib/inventory-client";
import { InvPage, useInv } from "./shell";
import { Empty, ErrorLine, Loading, Sheet, btnCta, card, inputCls, monoLabel, muted } from "./ui";

export interface Build {
  id: string; name: string; subteam: string | null; due_on: string | null; status: "open" | "done"; notes: string | null;
  parts: number; cost: number;
  items: ({ id: string; part_id: string; code: string; name: string; size_line: string | null; qty: number; used_qty: number; price: number | null;
    on_hand: number; short: number; note: string | null; track_pieces: boolean; shape: Shape; unit: string; size: Record<string, string | number> } & CutList)[] | null;
}

export default function Builds() {
  const { can, ready } = useInv();
  const [rows, setRows] = useState<Build[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const load = useCallback(() => { rpc<Build[]>("inv_builds_view").then(setRows).catch((e) => setErr(errMsg(e))); }, []);
  useEffect(() => { if (ready) load(); }, [ready, load]);
  return (
    <InvPage eyebrow="Builds" title="Builds" sub="Reserve parts for something you're making, so nobody else uses them."
      actions={can("allocate") ? <button type="button" className={btnCta} onClick={() => setAdding(true)}>New build</button> : undefined}>
      <ErrorLine>{err}</ErrorLine>
      {!rows ? <Loading /> : rows.length === 0 ? <Empty>No builds yet.</Empty> : (
        <ul className={`${card} divide-y divide-[color:var(--p-border)]`}>
          {rows.map((b) => (
            <li key={b.id}>
              <Link href={`/portal/inventory/builds/${b.id}`} className={`flex flex-wrap items-baseline justify-between gap-2 px-4 py-3 no-underline hover:bg-[color:var(--p-hint-bg)] ${b.status === "done" ? "opacity-60" : ""}`}>
                <span><b className="text-[color:var(--p-text)]">{b.name}</b>
                  <span className={`block text-xs ${muted}`}>{[b.subteam, b.due_on && `due ${shortDate(b.due_on)}`, `${b.parts} parts`, money(b.cost)].filter(Boolean).join(" · ")}</span></span>
                <span className="font-mono text-[0.62rem] uppercase tracking-[0.12em] text-[color:var(--p-accent)]">{b.status}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {adding && <BuildForm onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load(); }} />}
    </InvPage>
  );
}

export function BuildForm({ b, onClose, onSaved }: { b?: Build; onClose: () => void; onSaved: (id: string) => void }) {
  const { catalog } = useInv();
  const [name, setName] = useState(b?.name ?? "");
  const [subteam, setSubteam] = useState(b?.subteam ?? "");
  const [due, setDue] = useState(b?.due_on ?? "");
  const [notes, setNotes] = useState(b?.notes ?? "");
  const [status, setStatus] = useState(b?.status ?? "open");
  const [err, setErr] = useState<string | null>(null);
  return (
    <Sheet title={b ? "Edit build" : "New build"} onClose={onClose}>
      <form className="grid gap-3" onSubmit={async (e) => {
        e.preventDefault();
        try { onSaved(await rpc<string>("inv_save_build", { p_id: b?.id ?? null, p_name: name, p_subteam: subteam, p_due: due || null, p_status: status, p_notes: notes })); }
        catch (x) { setErr(errMsg(x)); }
      }}>
        <label className="grid gap-1"><span className={monoLabel}>Name</span><input value={name} onChange={(e) => setName(e.target.value)} required className={inputCls} placeholder="Comp bot drivetrain" /></label>
        <label className="grid gap-1"><span className={monoLabel}>Subteam</span>
          <select value={subteam} onChange={(e) => setSubteam(e.target.value)} className={inputCls}><option value="">–</option>{(catalog?.subteams ?? []).map((s) => <option key={s}>{s}</option>)}</select></label>
        <label className="grid gap-1"><span className={monoLabel}>Due</span><input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={inputCls} /></label>
        <label className="grid gap-1"><span className={monoLabel}>Notes</span><textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className={inputCls} /></label>
        {b && (
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={status === "done"} onChange={(e) => setStatus(e.target.checked ? "done" : "open")} />
            Done (releases what wasn&apos;t used)</label>
        )}
        <ErrorLine>{err}</ErrorLine>
        <button type="submit" className={btnCta}>Save</button>
      </form>
    </Sheet>
  );
}
