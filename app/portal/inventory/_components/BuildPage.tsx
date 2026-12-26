"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { cutListLabel, money, partHref, qty, shortDate, stockUnit, type PartRow, type PartView } from "@/lib/inventory";
import { downloadCsv, errMsg, rpc } from "@/lib/inventory-client";
import { AllocateSheet, EditAllocationSheet } from "./Allocate";
import { BuildForm, type Build } from "./Builds";
import { CutSheet } from "./CutStock";
import { InvPage, useInv } from "./shell";
import { Empty, ErrorLine, Loading, Sheet, btnCta, btnGhost, btnSmall, card, inputCls, muted, th, toast, Toaster } from "./ui";

type Item = NonNullable<Build["items"]>[number];

export default function BuildPage() {
  const { id } = useParams<{ id: string }>();
  const { can, ready, refreshCounts } = useInv();
  const [b, setB] = useState<Build | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<PartRow | null>(null);
  const [cutting, setCutting] = useState<{ v: PartView; item: Item } | null>(null);
  const [changing, setChanging] = useState<Item | null>(null);
  const load = useCallback(() => {
    rpc<Build[]>("inv_builds_view", { p_build: id }).then((r) => setB(r[0] ?? null)).catch((e) => setErr(errMsg(e)));
  }, [id]);
  useEffect(() => { if (ready) load(); }, [ready, load]);

  if (b === undefined) return <InvPage eyebrow="Build" title="…">{err ? <ErrorLine>{err}</ErrorLine> : <Loading />}</InvPage>;
  if (b === null) return <InvPage eyebrow="Build" title="Not found"><Empty>That build is gone.</Empty></InvPage>;
  const items = b.items ?? [];
  const open = b.status === "open";
  const canAdd = can("allocate") && open;
  const act = async (fn: string, aid: string) => {
    try { await rpc(fn, { p_id: aid }); toast({ text: fn === "inv_use_allocation" ? "Taken from stock." : "Released." }); load(); refreshCounts(); }
    catch (e) { toast({ text: errMsg(e), bad: true }); }
  };
  const cut = async (i: Item) => {
    try {
      const v = await rpc<PartView | null>("inv_part_view", { p_code: i.code });
      if (v) setCutting({ v, item: i });
    } catch (e) { toast({ text: errMsg(e), bad: true }); }
  };
  const done = () => { load(); refreshCounts(); };
  return (
    <InvPage eyebrow={[{ label: "Builds", href: "/portal/inventory/builds" }, { label: b.name }]} title={b.name}
      sub={[b.subteam, b.due_on && `due ${shortDate(b.due_on)}`, b.status === "done" ? "Done" : "Open", `${money(b.cost)} of parts`].filter(Boolean).join(" · ")}
      actions={<>
        {canAdd && <button type="button" className={btnCta} onClick={() => setAdding(true)}>+ Add part</button>}
        {can("allocate") && <button type="button" className={btnGhost} onClick={() => setEditing(true)}>Edit</button>}
        {can("export") && items.length > 0 && <button type="button" className={btnSmall} onClick={() => downloadCsv(`${b.name}.csv`, [
          ["Code", "Part", "Size", "Cut list", "Reserved", "Used", "Short", "Price"],
          ...items.map((i) => [i.code, i.name, i.size_line, cutListLabel(i), i.qty, i.used_qty, i.short, i.price])])}>Export CSV</button>}
      </>}>
      <Toaster onUndone={done} />
      {b.notes && <p className="mb-4 whitespace-pre-line">{b.notes}</p>}
      {items.length === 0 ? (
        <Empty>Nothing reserved yet. {canAdd && <button type="button" className="underline" onClick={() => setAdding(true)}>Add a part</button>}</Empty>
      ) : (
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full min-w-[560px] border-collapse text-sm">
            <thead><tr className="border-b border-[color:var(--p-border-strong)]">
              <th className={th}>Part</th><th className={`${th} text-right`}>Reserved</th><th className={`${th} text-right`}>Used</th><th className={`${th} text-right`}>Short</th><th className={th}><span className="sr-only">Actions</span></th>
            </tr></thead>
            <tbody>
              {items.map((i) => {
                const unit = i.track_pieces ? stockUnit(i) : "";
                const left = i.used_qty < i.qty;
                return (
                  <tr key={i.id} className="border-b border-[color:var(--p-border)]">
                    <td className="px-3 py-2"><Link href={partHref(i.code)} className="font-semibold text-[color:var(--p-text)]">{i.name}</Link>
                      <span className={`block text-xs ${muted}`}>{i.size_line || i.code}</span>
                      {i.cut_count && <span className="block text-xs font-semibold">Cut {cutListLabel(i)} · {i.cut_done} of {i.cut_count} cut</span>}</td>
                    <td className="px-3 py-2 text-right font-mono">{qty(i.qty)}{unit && <span className={`block text-[0.65rem] ${muted}`}>{unit}</span>}</td>
                    <td className="px-3 py-2 text-right font-mono">{qty(i.used_qty)}</td>
                    <td className={`px-3 py-2 text-right font-mono ${i.short > 0 ? "font-bold text-[color:var(--p-error-text)]" : muted}`}>{i.short > 0 ? qty(i.short) : "–"}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      {can("allocate") && open && left && (
                        <span className="inline-flex gap-1">
                          {can("move_stock") && (i.track_pieces
                            ? <button type="button" className={btnSmall} onClick={() => cut(i)}>✂ Cut</button>
                            : <button type="button" className={btnSmall} onClick={() => act("inv_use_allocation", i.id)}>Use</button>)}
                          <button type="button" className={btnSmall} onClick={() => setChanging(i)}>Edit</button>
                          <button type="button" className={btnSmall} onClick={() => act("inv_release_allocation", i.id)}>Release</button>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {editing && <BuildForm b={b} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); load(); }} />}
      {adding && <FindPart onClose={() => setAdding(false)} onPick={(p) => { setAdding(false); setPicked(p); }} />}
      {picked && <AllocateSheet part={picked} buildId={b.id} onClose={() => setPicked(null)} onDone={done} />}
      {changing && <EditAllocationSheet a={changing} part={changing} title={changing.name} onClose={() => setChanging(null)} onDone={done} />}
      {cutting && (
        <CutSheet v={cutting.v} onClose={() => { setCutting(null); done(); }} onDone={() => {}}
          initial={{ len: cutting.item.cut_len, width: cutting.item.cut_width, build: b.id }} />
      )}
    </InvPage>
  );
}

/** Search the catalog for a part to add to the build. */
function FindPart({ onClose, onPick }: { onClose: () => void; onPick: (p: PartRow) => void }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<PartRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const t = q.trim();
    if (t.length < 2) return;
    const c = new AbortController();
    const h = setTimeout(() => {
      rpc<PartRow[]>("inv_search", { q: t, lim: 20 }, c.signal).then((r) => { setRows(r ?? []); setErr(null); })
        .catch((e) => { if (!c.signal.aborted) setErr(errMsg(e)); });
    }, 250);
    return () => { clearTimeout(h); c.abort(); };
  }, [q]);
  const shown = q.trim().length >= 2 ? rows : null;
  return (
    <Sheet title="Add a part to the build" onClose={onClose}>
      <input value={q} onChange={(e) => setQ(e.target.value)} className={inputCls} placeholder="Search name, IPN, size, tag…" aria-label="Search parts" autoFocus />
      <ErrorLine>{err}</ErrorLine>
      <div className="mt-2 grid">
        {shown?.map((p) => (
          <button key={p.id} type="button" onClick={() => onPick(p)}
            className="flex items-baseline justify-between gap-3 rounded px-2 py-2 text-left text-sm hover:bg-[color:var(--p-hint-bg)]">
            <span className="min-w-0"><b>{p.name}</b> <span className={muted}>{p.size_line || p.ipn || p.code}</span></span>
            <span className={`shrink-0 font-mono text-xs ${p.available > 0 ? "" : "text-[color:var(--p-error-text)]"}`}>
              {qty(p.available)}{p.track_pieces ? ` ${stockUnit(p)}` : ""} free</span>
          </button>
        ))}
        {shown && shown.length === 0 && <p className={`px-2 py-2 text-sm ${muted}`}>No parts match.</p>}
        {!shown && <p className={`px-2 py-2 text-sm ${muted}`}>Type at least 2 letters. Cut stock (sheets, extrusion) can be reserved as a list of pieces.</p>}
      </div>
    </Sheet>
  );
}
