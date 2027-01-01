"use client";
// Checking things off: the box, the row, and the sheets for counting, photos and "something's wrong".
import { useState, type ReactNode } from "react";
import { GONE, STUCK, binOf, isOpen, mayTick, needsPhoto, short, stateOf, type Gone, type Item, type Photo, type Round, type Stuck } from "@/lib/checklists";
import { photoPath, type Change } from "@/lib/checklists-store";
import { Faces, PhotoThumb, Sheet, bigBtn, btnCta, btnGhost, inputCls, lbl, quiet, rowLine, stuckText, toast, useNames } from "./bits";
import { useChk } from "./shell";

/** What a list has to say about its items' boxes. */
export interface Rules { rounds: Round[]; round: string; runs: boolean; assigned_only: boolean; ticks: boolean; bosses?: string[] }
type Open = { kind: "count" | "stuck"; item: Item } | null;

export interface Ticker { rules: Rules; toggle: (i: Item) => void; stuck: (i: Item) => void; gone: (i: Item, g: Gone) => void; fixed: (i: Item) => void; photo: (i: Item, f: File) => void; photos: (i: Item) => (Photo & { file?: File })[]; sheet: ReactNode }

export function useTicker(rules: Rules): Ticker {
  const { ops: { add, ops }, undoable } = useChk();
  const names = useNames();
  const [open, setOpen] = useState<Open>(null);
  const { round, rounds } = rules;
  const word = rounds.length > 1 ? `: ${rounds.find((r) => r.id === round)?.name ?? ""}` : " checked off";
  const allowed = (i: Item) => {
    if (!rules.ticks) { toast({ text: "You can't check things off on this list.", bad: true }); return false; }
    if (mayTick(i, rules)) return true;
    toast({ text: `Only ${i.who.length ? names(i.who) : "the people it's given to"} can check off ${i.title}.`, bad: true });
    return false;
  };
  const back = (i: Item): Change => { const m = i.marks[round]; return m?.gone ? { k: "gone", round, gone: m.gone } : m?.stuck ? { k: "stuck", round, stuck: m.stuck, note: m.note ?? "" } : { k: "mark", round, n: m?.qty ?? 0 }; };
  const set = (i: Item, n: number, file?: File) => {
    add(i, ...(file ? [{ k: "photo", round, path: photoPath(i.id, file), file } as Change] : []), { k: "mark", round, n });
    // Undoing back to "stuck" would alert everyone again, so that one goes back to open.
    const old = back(i);
    undoable(n >= i.count ? `${i.title}${word}` : n ? `${i.title}: ${n} of ${i.count}` : `${i.title} unchecked`, () => add(i, old.k === "stuck" ? { k: "mark", round, n: 0 } : old));
  };
  const toggle = (i: Item) => {
    if (!allowed(i)) return;
    const s = stateOf(i, round, rounds);
    if (s === "done" || s === "gone" || s === "skip") {
      // "Not needed" may have been set in an earlier round.
      const at = s === "skip" ? rounds.find((r) => i.marks[r.id]?.gone === "skip")!.id : round;
      if (at !== round) { add(i, { k: "mark", round: at, n: 0 }); return; }
      set(i, 0);
    } else if (i.count > 1 || needsPhoto(i, round, rounds)) setOpen({ kind: "count", item: i });
    else set(i, 1);
  };
  return {
    rules, toggle,
    stuck: (i) => setOpen({ kind: "stuck", item: i }),
    gone: (i, g) => { if (allowed(i)) { add(i, { k: "gone", round, gone: g }); const old = back(i); undoable(`${i.title}: ${GONE[g].toLowerCase()}`, () => add(i, old.k === "stuck" ? { k: "mark", round, n: 0 } : old)); } },
    fixed: (i) => { if (allowed(i)) add(i, { k: "unstuck", round }); },
    photo: (i, file) => add(i, { k: "photo", round, path: photoPath(i.id, file), file }),
    photos: (i) => i.photos.map((p) => { const o = ops.find((x) => x.k === "photo" && x.path === p.path); return { ...p, file: o?.k === "photo" ? o.file : undefined }; }),
    sheet: open?.kind === "count" ? <CountSheet i={open.item} ask={needsPhoto(open.item, round, rounds)} onClose={() => setOpen(null)} onSave={(n, f) => { set(open.item, n, f); setOpen(null); }} />
      : open ? <StuckSheet i={open.item} bosses={names(rules.bosses ?? [])} onClose={() => setOpen(null)} onSave={(stuck, note, f) => {
        const i = open.item;
        add(i, ...(f ? [{ k: "photo", round, path: photoPath(i.id, f), file: f } as Change] : []), { k: "stuck", round, stuck, note });
        setOpen(null);
        undoable(`${i.title}: ${STUCK[stuck].is.toLowerCase()}`, () => add(i, { k: "unstuck", round }));
      }} /> : null,
  };
}

/** The square to tap. Green when it's done, orange when it's stuck, part full while it's being counted. */
export function TickBox({ i, t }: { i: Item; t: Ticker }) {
  const { round, rounds } = t.rules;
  const s = stateOf(i, round, rounds), m = i.marks[round], locked = !t.rules.ticks || !mayTick(i, t.rules);
  const part = s === "open" && m?.qty ? m.qty / i.count : 0;
  const look = s === "done" ? "border-[#15803d] bg-[#15803d]" : s === "stuck" ? "border-[#b45309] bg-[#b45309]" : s === "gone" || s === "skip" ? "border-[#64748b] bg-[#64748b]" : locked ? "border-dashed border-[color:var(--t-band-line)]" : "border-[color:var(--t-dash)] bg-[color:var(--p-surface)]";
  return (
    <button type="button" role="checkbox" aria-checked={s === "done" || (part ? "mixed" : false)} aria-disabled={locked || undefined} aria-label={`${i.title}${s === "stuck" ? ", stuck" : ""}`} onClick={() => t.toggle(i)}
      className={`grid size-11 shrink-0 place-items-center md:size-10 ${locked ? "cursor-not-allowed" : ""}`}>
      <span className={`relative grid size-[30px] place-items-center overflow-hidden rounded-[8px] border-2 text-[15px] font-extrabold text-white md:size-[22px] md:rounded-[6px] md:text-[13px] ${look}`}>
        {part > 0 && <span aria-hidden className="absolute inset-x-0 bottom-0 bg-[#15803d]/35" style={{ height: `${part * 100}%` }} />}
        <span aria-hidden>{s === "done" ? "✓" : s === "stuck" ? "!" : s === "gone" || s === "skip" ? "–" : ""}</span>
      </span>
    </button>
  );
}

/** "Checked off by Zoe M." in very small letters. */
export function Tag({ i, round }: { i: Item; round: string }) {
  const { person } = useChk();
  const m = i.marks[round];
  if (!m?.by || (!m.done && !m.gone)) return null;
  return <span className={`block text-[10px] leading-tight ${quiet}`}>{m.done ? "Checked off" : m.gone ? GONE[m.gone] + "," : ""} by {short(person(m.by)?.name ?? "Former member")}</span>;
}

export function ItemRow({ i, t, on, onOpen, extra }: { i: Item; t: Ticker; on?: boolean; onOpen: () => void; extra?: string }) {
  const { ops: { ops } } = useChk();
  const { round, rounds } = t.rules;
  const s = stateOf(i, round, rounds), m = i.marks[round], bin = binOf(i), open = isOpen(s);
  const waiting = ops.some((o) => o.item === i.id && !o.sent && !o.bad);
  const bits = [extra, bin && `Bin ${bin}`, i.count > 1 && (open && m?.qty ? `${m.qty} of ${i.count}` : open ? `${i.count} of them` : `${i.count}`), open && needsPhoto(i, round, rounds) && "photo needed", waiting && "waiting to send"].filter(Boolean);
  return (
    <li id={`i-${i.id}`} className={`flex items-center gap-1 pl-1.5 pr-3 md:pl-2.5 ${rowLine} ${s === "stuck" ? "bg-[#d97706]/15" : on ? "bg-[color:var(--p-hint-bg)]" : ""}`}>
      <TickBox i={i} t={t} />
      <button type="button" onClick={onOpen} aria-expanded={on} className="flex min-h-[52px] min-w-0 flex-1 items-center gap-2 py-1.5 text-left md:min-h-11">
        <span className="min-w-0 flex-1">
          <span className={`break-words text-[14.5px] leading-snug ${open ? "font-semibold" : `${quiet} ${s === "skip" ? "line-through" : ""}`}`}>{i.title}</span>
          {i.optional && open && <span className={`ml-1.5 whitespace-nowrap rounded-full border border-[color:var(--t-band-line)] px-1.5 text-[11px] ${quiet}`}>Optional</span>}
          {bits.length > 0 && <span className={`block text-[12px] leading-snug md:ml-1.5 md:inline ${quiet}`}>{bits.join(" · ")}</span>}
          {s === "stuck" && m?.stuck && <span className={`block text-[12px] font-semibold leading-snug ${stuckText}`}>{STUCK[m.stuck].is}{m.note ? `: ${m.note}` : ""}</span>}
          {s === "skip" && !m?.gone && <span className={`block text-[10px] leading-tight ${quiet}`}>{GONE.skip}</span>}
          <Tag i={i} round={round} />
        </span>
        {i.who.length > 0 ? <Faces ids={i.who} size={26} /> : i.subteam ? <span className={`text-[12px] ${quiet}`}>{i.subteam}</span> : null}
        <span aria-hidden className={`text-lg leading-none md:hidden ${quiet}`}>⋯</span>
      </button>
    </li>
  );
}

export function PhotoInput({ file, onPick, label = "Add a photo" }: { file?: File; onPick: (f: File) => void; label?: string }) {
  return (
    <label className={`flex min-h-12 cursor-pointer items-center justify-center rounded-xl border-2 border-dashed border-[color:var(--t-band-line)] px-3 text-center text-sm focus-within:outline focus-within:outline-2 ${quiet}`}>
      {file ? "✓ Photo ready. Tap to change it" : label}
      <input type="file" accept="image/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) onPick(f); e.target.value = ""; }} />
    </label>
  );
}

function CountSheet({ i, ask, onClose, onSave }: { i: Item; ask: boolean; onClose: () => void; onSave: (n: number, f?: File) => void }) {
  const [n, setN] = useState(i.count);
  const [file, setFile] = useState<File>();
  const step = (d: number) => setN((v) => Math.min(i.count, Math.max(0, v + d)));
  const need = ask && n >= i.count && !file;
  return (
    <Sheet title={i.count > 1 ? `How many ${i.title}?` : i.title} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (!need) onSave(n, file); }} className="grid gap-4">
        {i.count > 1 && (
          <div className="flex items-center justify-center gap-4">
            <button type="button" aria-label="One less" onClick={() => step(-1)} className={`${btnGhost} size-14 !p-0 text-2xl`}>−</button>
            <label className="text-center"><input type="number" inputMode="numeric" min={0} max={i.count} value={n} onChange={(e) => setN(Math.min(i.count, Math.max(0, Math.floor(Number(e.target.value) || 0))))} aria-label={`How many of ${i.count}`} className={`${inputCls} !w-24 text-center text-3xl font-bold`} /><span className={`mt-1 block text-sm ${quiet}`}>of {i.count}</span></label>
            <button type="button" aria-label="One more" onClick={() => step(1)} className={`${btnGhost} size-14 !p-0 text-2xl`}>+</button>
          </div>
        )}
        {ask && <PhotoInput file={file} onPick={setFile} label="Take a photo of it first" />}
        <button disabled={need} className={`${btnCta} ${bigBtn}`}>{need ? "Needs a photo first" : n >= i.count ? "Check it off" : `Save ${n} of ${i.count}`}</button>
      </form>
    </Sheet>
  );
}

function StuckSheet({ i, bosses, onClose, onSave }: { i: Item; bosses: string; onClose: () => void; onSave: (s: Stuck, note: string, f?: File) => void }) {
  const [kind, setKind] = useState<Stuck | null>(null);
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File>();
  return (
    <Sheet title={`What's wrong with ${i.title}?`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (kind) onSave(kind, note.trim(), file); }} className="grid gap-3">
        <div role="group" aria-label="What's wrong" className="grid grid-cols-2 gap-2">
          {(Object.keys(STUCK) as Stuck[]).map((k) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={`min-h-12 rounded-xl border-2 px-2 text-sm font-semibold ${kind === k ? "border-[color:var(--p-accent)] bg-[#d97706]/15" : "border-[color:var(--t-line)]"}`}>{STUCK[k].pick}</button>)}
        </div>
        <label className="grid gap-1"><span className={lbl}>Anything that helps</span><textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} placeholder="Where you've looked, what's broken" className={inputCls} /></label>
        <PhotoInput file={file} onPick={setFile} />
        <p className={`!m-0 text-[13px] ${quiet}`}>{bosses ? `${bosses} will get an alert.` : "Whoever runs the list will get an alert."} The item stays on the list.</p>
        <button disabled={!kind} className={`${btnCta} ${bigBtn}`}>Mark it stuck</button>
      </form>
    </Sheet>
  );
}

export const PhotoGrid = ({ list, title, onRemove }: { list: (Photo & { file?: File })[]; title: string; onRemove?: (p: Photo) => void }) => (list.length ? (
  <ul className="mb-2 grid grid-cols-2 gap-2">{list.map((p) => <li key={p.id} className="relative"><PhotoThumb path={p.path} file={p.file} alt={`Photo of ${title}`} />
    {onRemove && !p.waiting && <button type="button" aria-label="Remove this photo" onClick={() => onRemove(p)} className="absolute right-1 top-1 grid size-8 place-items-center rounded-full bg-black/60 text-white">×</button>}</li>)}</ul>
) : null);
