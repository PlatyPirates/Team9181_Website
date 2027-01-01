"use client";
// The fields of one item, used on a list, when starting one, and in a template.
import { useEffect, useState } from "react";
import { blankItem, type DraftItem, type Item, type List, type PartRef } from "@/lib/checklists";
import { change, errMsg, rpc } from "@/lib/checklists-client";
import { Check, Confirm, PeoplePick, Sheet, TeamPick, bigBtn, btnCta, inputCls, lateText, lbl, quiet } from "./bits";
import { useChk } from "./shell";

export function ItemFields({ v, put, rule }: { v: DraftItem; put: (p: Partial<DraftItem>) => void; /** What the list says about who can check things off. */ rule: boolean }) {
  const { boot } = useChk();
  return (
    <div className="grid gap-3.5 text-sm">
      <div className="grid gap-1"><span className={lbl}>Who&apos;s on it</span><PeoplePick label="Put someone on it" value={v.who} onChange={(who) => put({ who })} /></div>
      <label className="grid gap-1"><span className={lbl}>Or a sub-team</span><TeamPick label="Sub-team" value={v.subteam} onChange={(subteam) => put({ subteam })} none="Same as the section" /></label>
      <label className="grid gap-1"><span className={lbl}>Who can check it off</span>
        <select value={v.assigned_only == null ? "" : v.assigned_only ? "only" : "any"} onChange={(e) => put({ assigned_only: e.target.value ? e.target.value === "only" : null })} className={inputCls}>
          <option value="">Same as the list ({rule ? "only people on it" : "anyone"})</option><option value="any">Anyone</option><option value="only">Only people on it</option>
        </select></label>
      {boot.inventory && <PartPick value={v.part} onChange={(part) => put({ part })} />}
      <label className="grid gap-1"><span className={lbl}>Bin or place</span><input value={v.bin ?? ""} onChange={(e) => put({ bin: e.target.value || null })} maxLength={60} placeholder={v.part?.bin ? `${v.part.bin}, from Inventory` : "C-04, or “by the door”"} className={inputCls} /></label>
      <label className="grid gap-1"><span className={lbl}>Note</span><textarea value={v.note ?? ""} onChange={(e) => put({ note: e.target.value || null })} maxLength={500} rows={2} className={inputCls} /></label>
      <Check on={v.optional} onChange={(optional) => put({ optional })} title="Optional">The list can be finished without it.</Check>
      <Check on={v.photo} onChange={(photo) => put({ photo })} title="Needs a photo">It can&apos;t be checked off in the first round until someone adds one.</Check>
    </div>
  );
}

function PartPick({ value, onChange }: { value: PartRef | null; onChange: (p: PartRef | null) => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<PartRef[]>([]);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => { if (q.trim().length > 1) rpc<PartRef[]>("chk_find_parts", { p_q: q.trim() }).then((r) => live && setHits(r ?? [])).catch(() => {}); else setHits([]); }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  if (value) return <div className="grid gap-1"><span className={lbl}>Inventory part</span><p className="!m-0 flex flex-wrap items-center gap-2"><b className="min-w-0 break-words">{value.name}</b><span className={quiet}>{value.code}</span><button type="button" onClick={() => onChange(null)} className="min-h-9 underline">Unlink</button></p></div>;
  return (
    <div className="grid gap-1"><label className="grid gap-1"><span className={lbl}>Link an Inventory part</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or number. Its bin shows on the list" className={inputCls} /></label>
      {hits.length > 0 && <ul className="!m-0 max-h-48 list-none overflow-y-auto rounded-lg border border-[color:var(--t-line)] !p-0">{hits.map((p) => <li key={p.id}><button type="button" onClick={() => { onChange(p); setQ(""); }} className="min-h-10 w-full px-3 py-1.5 text-left hover:bg-[color:var(--p-hint-bg)]">{p.name} <span className={quiet}>{p.code}{p.bin ? ` · Bin ${p.bin}` : ""}</span></button></li>)}</ul>}</div>
  );
}

/** Add or change one item on a list that's going. */
export function ItemSheet({ list, item, section, onClose, onRemoved }: { list: List; item?: Item; section?: string; onClose: () => void; onRemoved?: () => void }) {
  const { refresh } = useChk();
  const [v, setV] = useState<DraftItem>(item ? { title: item.title, count: item.count, optional: item.optional, photo: item.photo, note: item.note, bin: item.bin, part: item.part, subteam: item.subteam, assigned_only: item.assigned_only, who: item.who } : blankItem());
  const [sec, setSec] = useState(item?.section ?? section ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const put = (p: Partial<DraftItem>) => setV((x) => ({ ...x, ...p }));
  const send = async (p: Record<string, unknown>, done: () => void) => {
    setBusy(true); setErr(null);
    try { await change("chk_save_item", { p }); refresh(); done(); } catch (e) { setErr(errMsg(e)); setBusy(false); setGone(false); }
  };
  return (
    <Sheet title={item ? "Edit item" : "Add an item"} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); send({ ...v, count: v.count || 1, ...(item ? { id: item.id, ...(sec !== item.section ? { section: sec } : {}) } : { list: list.id, section: sec }) }, onClose); }} className="grid gap-3.5 text-sm">
        <div className="flex gap-2"><label className="grid min-w-0 flex-1 gap-1"><span className={lbl}>Item</span><input required maxLength={160} value={v.title} onChange={(e) => put({ title: e.target.value })} className={inputCls} /></label>
          <label className="grid w-20 gap-1"><span className={lbl}>How many</span><input type="number" min={1} max={999} required value={v.count || ""} onChange={(e) => put({ count: Number(e.target.value) })} className={inputCls} /></label></div>
        <label className="grid gap-1"><span className={lbl}>Section</span><select value={sec} onChange={(e) => setSec(e.target.value)} className={inputCls}>{list.sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <ItemFields v={v} put={put} rule={list.assigned_only} />
        {err && <p role="alert" className={`!m-0 font-semibold ${lateText}`}>{err}</p>}
        <button disabled={busy} className={`${btnCta} ${bigBtn}`}>{busy ? "Saving…" : item ? "Save" : "Add it"}</button>
        {item && <button type="button" onClick={() => setGone(true)} className={`min-h-10 text-sm font-semibold ${lateText}`}>Take it off the list</button>}
      </form>
      {gone && item && <Confirm title={`Take off ${item.title}?`} confirmLabel="Take it off" busy={busy} onCancel={() => setGone(false)} onConfirm={() => send({ id: item.id, remove: true }, () => { onClose(); onRemoved?.(); })}>Its ticks go too. If it&apos;s just not needed this time, mark it “Not needed” instead.</Confirm>}
    </Sheet>
  );
}
