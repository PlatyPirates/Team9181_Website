"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { money, partHref, qty, shortDate } from "@/lib/inventory";
import { downloadCsv, errMsg, rpc } from "@/lib/inventory-client";
import { BuildForm, type Build } from "./Builds";
import { InvPage, useInv } from "./shell";
import { Empty, ErrorLine, Loading, btnGhost, btnSmall, card, muted, th, toast, Toaster } from "./ui";

export default function BuildPage() {
  const { id } = useParams<{ id: string }>();
  const { can, ready } = useInv();
  const [b, setB] = useState<Build | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const load = useCallback(() => {
    rpc<Build[]>("inv_builds_view", { p_build: id }).then((r) => setB(r[0] ?? null)).catch((e) => setErr(errMsg(e)));
  }, [id]);
  useEffect(() => { if (ready) load(); }, [ready, load]);

  if (b === undefined) return <InvPage eyebrow="Build" title="…">{err ? <ErrorLine>{err}</ErrorLine> : <Loading />}</InvPage>;
  if (b === null) return <InvPage eyebrow="Build" title="Not found"><Empty>That build is gone.</Empty></InvPage>;
  const items = b.items ?? [];
  const act = async (fn: string, aid: string) => {
    try { await rpc(fn, { p_id: aid }); toast({ text: fn === "inv_use_allocation" ? "Taken from stock." : "Released." }); load(); }
    catch (e) { toast({ text: errMsg(e), bad: true }); }
  };
  return (
    <InvPage eyebrow="Build" title={b.name}
      sub={[b.subteam, b.due_on && `due ${shortDate(b.due_on)}`, b.status === "done" ? "Done" : "Open", `${money(b.cost)} of parts`].filter(Boolean).join(" · ")}
      actions={<>
        {can("allocate") && <button type="button" className={btnGhost} onClick={() => setEditing(true)}>Edit</button>}
        {can("export") && items.length > 0 && <button type="button" className={btnSmall} onClick={() => downloadCsv(`${b.name}.csv`, [
          ["Code", "Part", "Size", "Reserved", "Used", "Short", "Price"], ...items.map((i) => [i.code, i.name, i.size_line, i.qty, i.used_qty, i.short, i.price])])}>Export CSV</button>}
      </>}>
      <Toaster />
      {b.notes && <p className="mb-4 whitespace-pre-line">{b.notes}</p>}
      {items.length === 0 ? <Empty>Nothing reserved. Open a part and use Allocate.</Empty> : (
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full min-w-[560px] border-collapse text-sm">
            <thead><tr className="border-b border-[color:var(--p-border-strong)]">
              <th className={th}>Part</th><th className={`${th} text-right`}>Reserved</th><th className={`${th} text-right`}>Used</th><th className={`${th} text-right`}>Short</th><th className={th}><span className="sr-only">Actions</span></th>
            </tr></thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id} className="border-b border-[color:var(--p-border)]">
                  <td className="px-3 py-2"><Link href={partHref(i.code)} className="font-semibold text-[color:var(--p-text)]">{i.name}</Link><span className={`block text-xs ${muted}`}>{i.size_line || i.code}</span></td>
                  <td className="px-3 py-2 text-right font-mono">{qty(i.qty)}</td>
                  <td className="px-3 py-2 text-right font-mono">{qty(i.used_qty)}</td>
                  <td className={`px-3 py-2 text-right font-mono ${i.short > 0 ? "font-bold text-[color:var(--p-error-text)]" : muted}`}>{i.short > 0 ? qty(i.short) : "–"}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    {can("allocate") && b.status === "open" && i.used_qty < i.qty && (
                      <span className="inline-flex gap-1">
                        {can("move_stock") && <button type="button" className={btnSmall} onClick={() => act("inv_use_allocation", i.id)}>Use</button>}
                        <button type="button" className={btnSmall} onClick={() => act("inv_release_allocation", i.id)}>Release</button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <BuildForm b={b} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); load(); }} />}
    </InvPage>
  );
}
