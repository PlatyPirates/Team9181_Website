"use client";
import { useState } from "react";
import type { Topic } from "@/lib/docs";
import { rpc } from "@/lib/inventory-client";
import { Empty } from "./bits";
import { Page, useDocs, useSave } from "./shell";
import { btnCta, btnGhost, btnSmall, card, inputCls, lbl, muted } from "./ui";

const COLORS = ["#6b1e2a", "#1d4ed8", "#0f766e", "#15803d", "#a16207", "#c2410c", "#7c3aed", "#be185d", "#475569"];

export function Topics() {
  const { tops, under } = useDocs();
  const [adding, setAdding] = useState(false);
  return (
    <Page title="Topics" sub="How docs are sorted. Topics go two deep, and a doc can be in several." need="organize" actions={<button type="button" className={btnCta} onClick={() => setAdding(true)}>+ New topic</button>}>
      <div className="max-w-3xl space-y-4">
        {adding && <div className={`${card} p-4`}><Edit onDone={() => setAdding(false)} /></div>}
        {tops.map((t) => <section key={t.id} className={`${card} overflow-hidden`}><Row t={t} />{under(t.id).map((s) => <Row key={s.id} t={s} sub />)}<AddUnder parent={t} /></section>)}
        {!tops.length && <div className={card}><Empty>No topics yet.</Empty></div>}
      </div>
    </Page>
  );
}

function AddUnder({ parent }: { parent: Topic }) {
  const [on, setOn] = useState(false);
  return on ? <div className="p-4 pl-10"><Edit parent={parent} onDone={() => setOn(false)} /></div> : <button type="button" onClick={() => setOn(true)} className={`w-full px-4 py-2.5 pl-10 text-left text-[13.5px] ${muted} hover:bg-[color:var(--p-hint-bg)]`}>+ Add a topic in {parent.name}</button>;
}

function Row({ t, sub }: { t: Topic; sub?: boolean }) {
  const { reload } = useDocs();
  const [mode, setMode] = useState<"edit" | "delete" | null>(null);
  const { save, busy, mark } = useSave();
  const move = (by: number) => save(async () => { await rpc("doc_topic_move", { p_id: t.id, p_by: by }); await reload(); }, "");
  return (
    <div className="border-b border-[color:var(--t-row-line)]">
      <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 ${sub ? "pl-10" : ""}`}>
        {!sub && <span aria-hidden className="size-3.5 shrink-0 rounded" style={{ background: t.color }} />}
        <span className={`min-w-0 flex-[1_1_8rem] break-words ${sub ? "text-[14.5px]" : "text-base font-bold"}`}>{t.name} <span className={`text-[12.5px] font-normal ${muted}`}>{t.n}</span></span>
        <span className="flex gap-1.5"><button type="button" disabled={busy} aria-label={`Move ${t.name} up`} className={btnSmall} onClick={() => move(-1)}>↑</button><button type="button" disabled={busy} aria-label={`Move ${t.name} down`} className={btnSmall} onClick={() => move(1)}>↓</button>
          <button type="button" className={btnSmall} onClick={() => setMode(mode === "edit" ? null : "edit")}>Edit</button><button type="button" className={btnSmall} onClick={() => setMode(mode === "delete" ? null : "delete")}>Delete</button></span>{mark}
      </div>
      {mode === "edit" && <div className="px-4 pb-4"><Edit t={t} onDone={() => setMode(null)} /></div>}
      {mode === "delete" && <div className="px-4 pb-4"><Remove t={t} onDone={() => setMode(null)} /></div>}
    </div>
  );
}

function Edit({ t, parent, onDone }: { t?: Topic; parent?: Topic; onDone: () => void }) {
  const { tops, under, reload } = useDocs();
  const [name, setName] = useState(t?.name ?? ""), [color, setColor] = useState(t?.color ?? parent?.color ?? COLORS[0]!), [up, setUp] = useState(t?.parent ?? parent?.id ?? "");
  const { save, busy, mark } = useSave();
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save(async () => { await rpc("doc_topic_save", { p: { id: t?.id ?? null, parent: up || null, name, color } }); await reload(); onDone(); }); }}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><label className="block"><span className={`${lbl} mb-1 block`}>Name</span><input autoFocus required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} /></label>
        {!(t && under(t.id).length) && <label className="block"><span className={`${lbl} mb-1 block`}>Inside</span><select value={up} onChange={(e) => setUp(e.target.value)} className={inputCls}><option value="">Nothing, it&apos;s a main topic</option>{tops.filter((x) => x.id !== t?.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}</div>
      {!up && <div role="radiogroup" aria-label="Color" className="flex flex-wrap gap-2">{COLORS.map((c) => <button key={c} type="button" role="radio" aria-checked={c === color} aria-label={`Color ${c}`} onClick={() => setColor(c)} className={`size-7 rounded-lg ${c === color ? "ring-2 ring-[color:var(--p-accent)] ring-offset-2" : ""}`} style={{ background: c }} />)}</div>}
      <div className="flex flex-wrap items-center gap-2"><button disabled={busy || !name.trim()} className={btnCta}>Save</button><button type="button" className={btnGhost} onClick={onDone}>Cancel</button>{mark}</div>
    </form>
  );
}

function Remove({ t, onDone }: { t: Topic; onDone: () => void }) {
  const { boot, topicPath, under, reload } = useDocs();
  const [to, setTo] = useState("");
  const { save, busy, mark } = useSave();
  return (
    <div role="alertdialog" aria-label={`Delete ${t.name}`} className="space-y-3 rounded-xl border border-[color:var(--p-border-strong)] bg-[color:var(--t-note)] p-3 text-sm">
      <div>The docs stay.{under(t.id).length > 0 && ` The ${under(t.id).length} topics inside it go too.`}</div>
      <label className="block"><span className={`${lbl} mb-1 block`}>Move its docs to</span><select value={to} onChange={(e) => setTo(e.target.value)} className={inputCls}><option value="">Nowhere. Docs with no other topic go to the Inbox</option>{boot.topics.filter((x) => x.id !== t.id && x.parent !== t.id).map((x) => <option key={x.id} value={x.id}>{topicPath(x.id)}</option>)}</select></label>
      <div className="flex flex-wrap items-center gap-2"><button type="button" disabled={busy} className={btnCta} onClick={() => save(async () => { await rpc("doc_topic_delete", { p_id: t.id, p_to: to || null }); onDone(); await reload(); })}>Delete topic</button><button type="button" className={btnGhost} onClick={onDone}>Cancel</button>{mark}</div>
    </div>
  );
}
