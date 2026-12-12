"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { MOVE_LABEL, partHref, qty, signed, treeOrder, type Move } from "@/lib/inventory";
import { downloadCsv, errMsg, rpc, sb } from "@/lib/inventory-client";
import { InvPage, useInv } from "./shell";
import { Empty, ErrorLine, LocChip, Loading, btnSmall, card, inputCls, monoLabel, muted, th, toast, Toaster } from "./ui";

interface F { part: string; actor: string; location: string; category: string; kind: string; from: string; to: string }
const KINDS = [["", "All changes"], ["takes", "Takes"], ["adds", "Adds"], ["count", "Counts"], ["move", "Moves"], ["receive", "Received"], ["cut", "Cuts"], ["build", "Builds"], ["undo", "Undos"]];

export default function History() {
  const sp = useSearchParams();
  const { catalog, can, ready } = useInv();
  const [f, setF] = useState<F>({ part: sp.get("part") ?? "", actor: "", location: sp.get("loc") ?? "", category: "", kind: "", from: "", to: "" });
  const [data, setData] = useState<{ key: string; rows: Move[]; now: number } | null>(null);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [me, setMe] = useState<string | null>(null);
  useEffect(() => { sb().auth.getUser().then(({ data }) => setMe(data.user?.id ?? null)); }, []);

  const filters = useCallback(() => ({ ...f, actor: f.actor === "me" ? me : "" }), [f, me]);
  const key = JSON.stringify(filters());
  const load = useCallback((before: number | null) => {
    rpc<Move[]>("inv_history", { p_filters: JSON.parse(key), p_before: before, p_limit: 50 }).then((r) => {
      setData((x) => ({ key, rows: before && x?.key === key ? [...x.rows, ...r] : r, now: Date.now() }));
      setDone(r.length < 50);
      setErr(null);
    }).catch((e) => setErr(errMsg(e)));
  }, [key]);
  useEffect(() => { if (ready && (f.actor !== "me" || me)) load(null); }, [ready, load, f.actor, me]);
  // Older rows stay hidden while new filters load.
  const rows = data?.key === key ? data.rows : null;
  const now = data?.now ?? 0;

  const undo = async (m: Move) => {
    try { await rpc("inv_undo", { p_move: m.id }); toast({ text: "Undone." }); load(null); } catch (e) { toast({ text: errMsg(e), bad: true }); }
  };
  const canUndo = (m: Move) => !m.undone && m.kind !== "undo" && m.source !== "purchases" && m.qty !== 0
    && (can("undo_moves") || (m.actor_id === me && now - new Date(m.at).getTime() < 10 * 60 * 1000));
  const exportCsv = async () => {
    const all: Move[] = [];
    let before: number | null = null;
    for (let i = 0; i < 20; i++) {
      const r: Move[] = await rpc<Move[]>("inv_history", { p_filters: filters(), p_before: before, p_limit: 500 });
      all.push(...r);
      if (r.length < 500) break;
      before = r[r.length - 1]!.id;
    }
    downloadCsv("inventory-history.csv", [["When", "Who", "Part code", "Part", "Change", "Qty", "After", "Location", "Reason", "Build", "Note", "Undone"],
      ...all.map((m) => [m.at, m.who, m.code, m.name, MOVE_LABEL[m.kind] ?? m.kind, m.qty, m.after_qty, m.loc_code, m.reason, m.build, m.note, m.undone ? "yes" : ""])]);
  };
  const set = (k: keyof F, v: string) => setF((x) => ({ ...x, [k]: v }));
  const sel = `${inputCls} w-auto`;

  return (
    <InvPage eyebrow="History" title="History" sub="Every stock change, newest first." wide
      actions={can("export") ? <button type="button" className={btnSmall} onClick={exportCsv}>Export CSV</button> : undefined}>
      <Toaster />
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <label className="grid gap-1"><span className={monoLabel}>Part code</span>
          <input value={f.part} onChange={(e) => set("part", e.target.value.toUpperCase())} placeholder="P-7K3D" className={`${inputCls} w-32 font-mono`} /></label>
        <label className="grid gap-1"><span className={monoLabel}>Change</span>
          <select value={f.kind} onChange={(e) => set("kind", e.target.value)} className={sel}>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className="grid gap-1"><span className={monoLabel}>Who</span>
          <select value={f.actor} onChange={(e) => set("actor", e.target.value)} className={sel}><option value="">Everyone</option><option value="me">Me</option></select></label>
        <label className="grid gap-1"><span className={monoLabel}>Location</span>
          <select value={f.location} onChange={(e) => set("location", e.target.value)} className={sel}>
            <option value="">Any</option>
            {treeOrder(catalog?.locations ?? []).map((l) => <option key={l.id} value={l.id}>{"  ".repeat(l.depth)}{l.code}</option>)}
          </select></label>
        <label className="grid gap-1"><span className={monoLabel}>Category</span>
          <select value={f.category} onChange={(e) => set("category", e.target.value)} className={sel}>
            <option value="">Any</option>
            {treeOrder(catalog?.categories ?? []).map((c) => <option key={c.id} value={c.id}>{"  ".repeat(c.depth)}{c.name}</option>)}
          </select></label>
        <label className="grid gap-1"><span className={monoLabel}>From</span><input type="date" value={f.from} onChange={(e) => set("from", e.target.value)} className={sel} /></label>
        <label className="grid gap-1"><span className={monoLabel}>To</span><input type="date" value={f.to} onChange={(e) => set("to", e.target.value)} className={sel} /></label>
      </div>
      <ErrorLine>{err}</ErrorLine>
      {!rows ? <Loading /> : rows.length === 0 ? <Empty>No changes match.</Empty> : (
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full min-w-[720px] border-collapse text-sm">
            <thead><tr className="border-b border-[color:var(--p-border-strong)]">
              <th className={th}>When</th><th className={th}>Part</th><th className={th}>Change</th><th className={`${th} text-right`}>Qty</th>
              <th className={th}>Location</th><th className={th}>Who</th><th className={th}><span className="sr-only">Undo</span></th>
            </tr></thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id} className={`border-b border-[color:var(--p-border)] ${m.undone ? "opacity-50" : ""}`}>
                  <td className="whitespace-nowrap px-3 py-2">{new Date(m.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</td>
                  <td className="px-3 py-2"><Link href={partHref(m.code!)} className="font-semibold text-[color:var(--p-text)]">{m.name}</Link>
                    <span className={`block text-xs ${muted}`}>{m.size_line || m.code}</span></td>
                  <td className="px-3 py-2">{MOVE_LABEL[m.kind] ?? m.kind}{m.source === "purchases" ? " · Purchases" : ""}
                    <span className={`block text-xs ${muted}`}>{[m.reason, m.build, m.note].filter(Boolean).join(" · ")}</span></td>
                  <td className={`whitespace-nowrap px-3 py-2 text-right font-mono ${m.undone ? "line-through" : ""}`}>
                    <b style={{ color: m.qty < 0 ? "#b91c1c" : m.qty > 0 ? "#15803d" : undefined }}>{signed(Number(m.qty))}</b>
                    {m.after_qty != null && <span className={muted}> → {qty(m.after_qty)}</span>}</td>
                  <td className="px-3 py-2">{m.loc_code && <LocChip loc={{ code: m.loc_code, name: m.loc_code, color: m.loc_color ?? null }} />}</td>
                  <td className="px-3 py-2">{m.who ?? "–"}</td>
                  <td className="px-3 py-2 text-right">{canUndo(m) && <button type="button" className={btnSmall} onClick={() => undo(m)}>Undo</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!done && <div className="p-3 text-center"><button type="button" className="font-semibold text-[color:var(--p-accent)] underline" onClick={() => load(rows[rows.length - 1]!.id)}>Load older</button></div>}
        </div>
      )}
    </InvPage>
  );
}
