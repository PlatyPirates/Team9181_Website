"use client";
// Sections and their items, for a template, a new list, or a whole list at once.
import { useState } from "react";
import { blankItem, blankSection, readPaste, type DraftItem, type DraftSection } from "@/lib/checklists";
import { ItemFields } from "./ItemForm";
import { PeoplePick, Sheet, TeamPick, bigBtn, box, btnCta, inputCls, lbl, lineBtn, quiet, rowLine } from "./bits";

/** `k` only tells rows apart on screen; clean() takes it off. */
export type EItem = DraftItem & { k: string };
export type ESection = Omit<DraftSection, "items"> & { k: string; items: EItem[] };
const key = () => crypto.randomUUID();
export const toEdit = (l: DraftSection[]): ESection[] => l.map((s) => ({ ...s, who: s.who ?? [], k: s.id ?? key(), items: s.items.map((i) => ({ ...blankItem(), ...i, k: i.id ?? key() })) }));
export const clean = (l: ESection[]): DraftSection[] => l.map(({ k: _s, ...s }) => { void _s; return { ...s, name: s.name.trim(), items: s.items.filter((i) => i.title.trim()).map(({ k: _i, ...i }) => { void _i; return { ...i, title: i.title.trim(), count: i.count || 1 }; }) }; });
/** A section without a name, if it has anything in it. Empty ones are left out. */
export const nameless = (l: ESection[]) => l.some((s) => !s.name.trim() && s.items.some((i) => i.title.trim()));

const move = <T,>(l: T[], at: number, by: number) => { const to = at + by; if (to < 0 || to >= l.length) return l; const c = [...l]; [c[at], c[to]] = [c[to]!, c[at]!]; return c; };
const tiny = "grid size-9 shrink-0 place-items-center rounded-lg text-[15px] text-[color:var(--t-muted)] hover:bg-[color:var(--p-hint-bg)] disabled:opacity-30";

export function Editor({ value, onChange, rule }: { value: ESection[]; onChange: (f: (l: ESection[]) => ESection[]) => void; rule: boolean }) {
  const [more, setMore] = useState<string | null>(null);
  const [paste, setPaste] = useState(false);
  const sec = (k: string, p: Partial<ESection>) => onChange((l) => l.map((s) => (s.k === k ? { ...s, ...p } : s)));
  const item = (sk: string, k: string, p: Partial<EItem>) => onChange((l) => l.map((s) => (s.k === sk ? { ...s, items: s.items.map((i) => (i.k === k ? { ...i, ...p } : i)) } : s)));
  const addItem = (sk: string, after?: string) => {
    const n = { ...blankItem(), k: key() };
    onChange((l) => l.map((s) => { if (s.k !== sk) return s; const at = after ? s.items.findIndex((i) => i.k === after) + 1 : s.items.length; return { ...s, items: [...s.items.slice(0, at), n, ...s.items.slice(at)] }; }));
    setTimeout(() => document.getElementById(`e-${n.k}`)?.focus(), 30);
  };
  const open = value.flatMap((s) => s.items.map((i) => ({ s, i }))).find((x) => x.i.k === more);
  const tags = (i: EItem) => [i.optional && "optional", i.photo && "photo", i.bin ?? i.part?.bin, i.who.length && `${i.who.length} on it`, i.subteam, i.assigned_only != null && (i.assigned_only ? "only they check it off" : "anyone checks it off")].filter(Boolean).join(" · ");
  return (
    <div className="grid gap-3.5">
      {value.map((s, n) => (
        <section key={s.k} className={`${box} overflow-hidden`}>
          <div className="grid gap-2 border-b border-[color:var(--t-row-line)] bg-[color:var(--t-note)] p-3">
            <div className="flex items-center gap-1">
              <input aria-label="Section name" value={s.name} onChange={(e) => sec(s.k, { name: e.target.value })} maxLength={80} placeholder="Section name" className={`${inputCls} min-w-0 flex-1 font-bold`} />
              <button type="button" aria-label={`Move ${s.name || "section"} up`} disabled={!n} onClick={() => onChange((l) => move(l, l.findIndex((x) => x.k === s.k), -1))} className={tiny}>↑</button>
              <button type="button" aria-label={`Move ${s.name || "section"} down`} disabled={n === value.length - 1} onClick={() => onChange((l) => move(l, l.findIndex((x) => x.k === s.k), 1))} className={tiny}>↓</button>
              <button type="button" aria-label={`Remove ${s.name || "section"}`} onClick={() => { if (!s.items.some((i) => i.title) || window.confirm(`Remove ${s.name || "this section"} and its ${s.items.length} items?`)) onChange((l) => l.filter((x) => x.k !== s.k)); }} className={tiny}>×</button>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm"><div className="w-40"><TeamPick label={`Sub-team for ${s.name || "section"}`} value={s.subteam} onChange={(subteam) => sec(s.k, { subteam })} /></div><PeoplePick label={`Put someone on ${s.name || "section"}`} value={s.who} onChange={(who) => sec(s.k, { who })} /></div>
          </div>
          <ul className="!m-0 list-none !p-0">
            {s.items.map((i, at) => (
              <li key={i.k} className={`flex flex-wrap items-center gap-x-1 px-1 py-1 sm:px-2 ${rowLine}`}>
                <input id={`e-${i.k}`} aria-label="Item" value={i.title} maxLength={160} placeholder="Item" onChange={(e) => item(s.k, i.k, { title: e.target.value })}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addItem(s.k, i.k); } }}
                  onPaste={(e) => { const t = e.clipboardData.getData("text"); if (!t.trim().includes("\n")) return; e.preventDefault(); const add = toEdit(readPaste(t)).flatMap((x) => x.items); onChange((l) => l.map((x) => (x.k !== s.k ? x : { ...x, items: [...x.items.slice(0, at), ...(i.title ? [i] : []), ...add, ...x.items.slice(at + 1)] }))); }}
                  className="min-h-10 min-w-0 flex-1 basis-24 rounded-lg border border-transparent bg-transparent px-2 text-[14.5px] hover:border-[color:var(--t-line)] focus:border-[color:var(--t-line)]" />
                <label className="flex items-center gap-1 text-sm"><span className={quiet} aria-hidden>×</span><input type="number" aria-label={`How many ${i.title}`} min={1} max={999} value={i.count || ""} onChange={(e) => item(s.k, i.k, { count: Math.min(999, Math.max(0, Math.floor(Number(e.target.value)))) })} className="min-h-10 w-12 rounded-lg border border-[color:var(--t-line)] bg-transparent px-1.5 text-center" /></label>
                <button type="button" aria-label={`Move ${i.title || "item"} up`} disabled={!at} onClick={() => sec(s.k, { items: move(s.items, at, -1) })} className={`${tiny} max-sm:hidden`}>↑</button>
                <button type="button" aria-label={`Move ${i.title || "item"} down`} disabled={at === s.items.length - 1} onClick={() => sec(s.k, { items: move(s.items, at, 1) })} className={`${tiny} max-sm:hidden`}>↓</button>
                <button type="button" aria-label={`More about ${i.title || "item"}`} onClick={() => setMore(i.k)} className={tiny}>⋯</button>
                <button type="button" aria-label={`Remove ${i.title || "item"}`} onClick={() => sec(s.k, { items: s.items.filter((x) => x.k !== i.k) })} className={tiny}>×</button>
                {tags(i) && <span className={`basis-full px-2 pb-1 text-[12px] ${quiet}`}>{tags(i)}</span>}
              </li>
            ))}
            <li><button type="button" onClick={() => addItem(s.k)} className={`min-h-11 w-full px-4 text-left text-[13px] font-semibold ${quiet} hover:bg-[color:var(--p-hint-bg)]`}>+ Add an item</button></li>
          </ul>
        </section>
      ))}
      <div className="flex flex-wrap gap-2"><button type="button" onClick={() => onChange((l) => [...l, { ...blankSection(), k: key(), items: [] }])} className={`${lineBtn} flex-1 sm:flex-none`}>+ Add a section</button><button type="button" onClick={() => setPaste(true)} className={`${lineBtn} flex-1 sm:flex-none`}>Paste a list</button></div>
      {paste && <PasteSheet onClose={() => setPaste(false)} onAdd={(l) => {
        onChange((old) => {
          const out = [...old.filter((s) => s.name.trim() || s.items.some((i) => i.title.trim()))];
          for (const s of toEdit(l)) { const at = out.findIndex((x) => x.name.trim().toLowerCase() === s.name.toLowerCase()); if (at < 0) out.push(s); else out[at] = { ...out[at]!, items: [...out[at]!.items, ...s.items] }; }
          return out;
        });
        setPaste(false);
      }} />}
      {open && (
        <Sheet title={open.i.title || "Item"} onClose={() => setMore(null)}>
          <ItemFields v={open.i} put={(p) => item(open.s.k, open.i.k, p)} rule={rule} />
          <div className="mt-3 flex gap-2 sm:hidden"><button type="button" onClick={() => sec(open.s.k, { items: move(open.s.items, open.s.items.indexOf(open.i), -1) })} className={`${lineBtn} flex-1`}>↑ Move up</button><button type="button" onClick={() => sec(open.s.k, { items: move(open.s.items, open.s.items.indexOf(open.i), 1) })} className={`${lineBtn} flex-1`}>↓ Move down</button></div>
          <button type="button" onClick={() => setMore(null)} className={`${btnCta} ${bigBtn} mt-4 w-full`}>Done</button>
        </Sheet>
      )}
    </div>
  );
}

function PasteSheet({ onClose, onAdd }: { onClose: () => void; onAdd: (l: DraftSection[]) => void }) {
  const [text, setText] = useState("");
  const l = readPaste(text), n = l.reduce((x, s) => x + s.items.length, 0);
  return (
    <Sheet title="Paste a list" onClose={onClose}>
      {/* Not a form: this opens inside the list's own form. */}
      <div className="grid gap-3 text-sm">
        <label className="grid gap-1"><span className={lbl}>One item a line</span><textarea value={text} onChange={(e) => setText(e.target.value)} rows={10} placeholder={"Pit tools:\nTorque wrench\n2 x work lights\n\nPower:\n8 x robot batteries"} className={inputCls} /></label>
        <p className={`!m-0 ${quiet}`}>A line ending in “:” starts a section. “8 x batteries” sets how many.</p>
        <button type="button" onClick={() => onAdd(l)} disabled={!n} className={`${btnCta} ${bigBtn}`}>{n ? `Add ${n} item${n === 1 ? "" : "s"}${l.length > 1 ? ` in ${l.length} sections` : ""}` : "Add them"}</button>
      </div>
    </Sheet>
  );
}
