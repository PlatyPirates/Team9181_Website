"use client";
// Editing a layout: a small map of its sections, and under it what's in the section you pick.
import { useState, type ReactNode } from "react";
import LayoutPick from "@/components/portal/LayoutPick";
import { srcUrl, type UrlMap } from "@/components/training/Blocks";
import { MAX_CELLS, MAX_LAYERS, PIC_SIZES, cellShare, pictureBox, type Shape } from "@/lib/page-layout";
import { BLOCK_TYPES, CELL_TYPES, newBlock, newCell, newLayout, richText, type Block, type Cell, type PicPlace } from "@/lib/training";

type Lay = Extract<Block, { type: "layout" }>;
const small = "min-h-8 rounded border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] px-2 py-1 text-xs text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)] disabled:opacity-40";
const nameOf = (t: string) => BLOCK_TYPES.find((x) => x.type === t)?.label ?? t;

/** Size and place of an image or video. */
export function PlaceRow({ b, set, readOnly }: { b: PicPlace; set: (patch: Partial<Block>) => void; readOnly: boolean }) {
  const { size, side } = pictureBox(b), put = (p: PicPlace) => set(p as Partial<Block>);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[color:var(--p-text-muted)]">
      <label className="flex items-center gap-1.5">Size
        <select className={small} disabled={readOnly} value={size ?? ""} onChange={(e) => { const s = Number(e.target.value) || null; put({ size: s, side: !s || s === 100 ? null : side }); }}>
          <option value="">Automatic</option>
          {PIC_SIZES.map(([s, name]) => <option key={s} value={s}>{name}</option>)}
        </select></label>
      <label className="flex items-center gap-1.5">Place
        <select className={small} disabled={readOnly} value={side ?? "center"} onChange={(e) => { const s = pictureBox({ side: e.target.value }).side; put({ side: s, size: s !== "center" && (!size || size > 80) ? 50 : size }); }}>
          <option value="left">Left, words beside it</option><option value="center">Center</option><option value="right">Right, words beside it</option>
        </select></label>
    </div>
  );
}

/** Changes the list of sections that holds this one, however deep it is. A split with one section left is undone. */
function edit(l: Lay, id: string, fn: (cells: Cell[], i: number) => Cell[]): Lay {
  const i = l.cells.findIndex((c) => c.id === id);
  if (i >= 0) return { ...l, cells: fn(l.cells, i) };
  return { ...l, cells: l.cells.map((c) => ({ ...c, blocks: c.blocks.flatMap((b) => { if (b.type !== "layout") return [b]; const x = edit(b, id, fn); return x.cells.length === 1 ? x.cells[0]!.blocks : [x]; }) })) };
}
/** The section with this id, the layout it's in, and how many layouts deep that is. */
function locate(l: Lay, id: string, layer = 1): { cell: Cell; lay: Lay; layer: number } | null {
  for (const cell of l.cells) {
    if (cell.id === id) return { cell, lay: l, layer };
    for (const b of cell.blocks) if (b.type === "layout") { const f = locate(b, id, layer + 1); if (f) return f; }
  }
  return null;
}

function Peek({ b, urls }: { b: Block; urls: UrlMap }) {
  const src = b.type === "image" ? srcUrl(b.src, urls) : null;
  // eslint-disable-next-line @next/next/no-img-element -- a signed link to the lesson's own storage
  if (src) return <img src={src} alt="" className="max-h-16 max-w-full rounded" />;
  const words = b.type === "text" || b.type === "callout" ? richText(b.doc).trim() : b.type === "heading" ? b.text : "";
  return <span className="line-clamp-2 max-w-full break-words">{words || nameOf(b.type)}</span>;
}

function Map({ l, urls, on, pick }: { l: Lay; urls: UrlMap; on: string; pick: (id: string) => void }) {
  return (
    <div className={`flex min-w-0 flex-1 gap-1.5 ${l.dir === "col" ? "flex-col" : ""}`}>
      {l.cells.map((c, i) => {
        const own = c.blocks.filter((b) => b.type !== "layout"), split = own.length < c.blocks.length;
        return (
          <div key={c.id} className="flex min-w-0 flex-col gap-1.5" style={{ flex: l.dir === "row" ? `${cellShare(c.g)} 1 0` : "1 1 auto" }}>
            {(own.length > 0 || !split) && <button type="button" aria-pressed={on === c.id} aria-label={`Section ${i + 1}`} onClick={() => pick(c.id)}
              className={`flex w-full flex-col items-center justify-center gap-1 overflow-hidden rounded-lg border p-1.5 text-center text-xs min-h-14 ${split ? "" : "flex-1"} ${on === c.id ? "border-2 border-[color:var(--p-accent)] bg-[color:var(--p-hint-bg)] text-[color:var(--p-text)]" : "border-dashed border-[color:var(--p-border-strong)] text-[color:var(--p-text-muted)] hover:bg-[color:var(--p-hint-bg)]"}`}>
              {own.slice(0, 3).map((b) => <Peek key={b.id} b={b} urls={urls} />)}
              {!own.length && "Empty"}
            </button>}
            {c.blocks.map((b) => b.type === "layout" && <Map key={b.id} l={b} urls={urls} on={on} pick={pick} />)}
          </div>
        );
      })}
    </div>
  );
}

/** The first section with nothing in it, or the first one. */
function firstEmpty(l: Lay): string {
  const all: Cell[] = [], walk = (x: Lay) => x.cells.forEach((c) => { const kids = c.blocks.filter((b): b is Lay => b.type === "layout"); if (kids.length) kids.forEach(walk); else all.push(c); });
  walk(l);
  return (all.find((c) => !c.blocks.length) ?? all[0])?.id ?? "";
}

interface Props {
  b: Lay; set: (patch: Partial<Block>) => void; urls: UrlMap; readOnly: boolean;
  /** Draws the editor for one block in a section. */
  block: (x: Block, patch: (p: Partial<Block>) => void) => ReactNode;
}

/** A new layout starts by picking its structure. */
export function LayoutEditor(p: Props) {
  const [first, setFirst] = useState("");
  if (p.b.cells.length) return <Sections key={p.b.id} {...p} first={first} />;
  if (p.readOnly) return null;
  return <LayoutPick title="Pick a structure" room={MAX_LAYERS} onPick={(s) => { const l = newLayout(s); setFirst(firstEmpty(l)); p.set({ dir: l.dir, cells: l.cells } as Partial<Block>); }} />;
}

function Sections({ b, set, urls, readOnly, block, first }: Props & { /** The section to start in. */ first: string }) {
  const [on, setOn] = useState(first || firstEmpty(b)), [splitting, setSplitting] = useState(false);
  const f = locate(b, on) ?? { cell: b.cells[0]!, lay: b, layer: 1 }, { cell, lay } = f, at = lay.cells.indexOf(cell);
  const cells = (fn: (cells: Cell[], i: number) => Cell[]) => set({ cells: edit(b, cell.id, fn).cells } as Partial<Block>);
  const put = (patch: Partial<Cell>) => cells((cs, i) => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const blocks = (bs: Block[]) => put({ blocks: bs });
  const swap = (i: number, j: number) => { const n = cell.blocks.slice(); [n[i], n[j]] = [n[j]!, n[i]!]; blocks(n); };
  const split = (s: Shape) => { const l = newLayout(s, cell.blocks); blocks([l]); setOn(firstEmpty(l)); setSplitting(false); };
  const flip = () => { if (lay.id === b.id) set({ dir: b.dir === "row" ? "col" : "row" } as Partial<Block>); };
  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="flex rounded-lg bg-[color:var(--p-input-bg)] p-2"><Map l={b} urls={urls} on={cell.id} pick={(id) => { setOn(id); setSplitting(false); }} /></div>
      <p className="!m-0 text-xs text-[color:var(--p-text-faint)]">Pick a section above to fill it. Phones show sections one under the other.</p>
      {!readOnly && <div role="group" aria-label="Section" className="flex flex-wrap items-center gap-1">
        <span className="mr-1 text-xs font-semibold text-[color:var(--p-text)]">Section {at + 1} of {lay.cells.length}</span>
        <button type="button" className={small} aria-expanded={splitting} disabled={f.layer >= MAX_LAYERS} onClick={() => setSplitting(!splitting)}>Split</button>
        <button type="button" className={small} disabled={lay.cells.length >= MAX_CELLS} onClick={() => { const n = newCell(); cells((cs, i) => cs.toSpliced(i + 1, 0, n)); setOn(n.id); }}>+ Section</button>
        {lay.dir === "row" && <><button type="button" className={small} disabled={cell.g >= 6} onClick={() => put({ g: cellShare(cell.g + 1) })}>Wider</button><button type="button" className={small} disabled={cell.g <= 1} onClick={() => put({ g: cellShare(cell.g - 1) })}>Narrower</button></>}
        <button type="button" className={small} disabled={lay.cells.length < 2} onClick={() => {
          if (cell.blocks.length && !window.confirm("Delete this section and what's in it?")) return;
          setOn((lay.cells[at + 1] ?? lay.cells[at - 1])?.id ?? ""); cells((cs, i) => cs.filter((_, j) => j !== i));
        }}>Delete section</button>
        {lay.id === b.id && <button type="button" className={small} onClick={flip}>{b.dir === "row" ? "Stack them" : "Put them side by side"}</button>}
      </div>}
      {splitting && <LayoutPick title="Split this section" room={MAX_LAYERS - f.layer} onClose={() => setSplitting(false)} onPick={split} />}
      {cell.blocks.map((x, i) => (
        <div key={x.id} className="min-w-0 rounded-lg border border-[color:var(--p-border)] p-2.5">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
            <span className="font-mono text-[0.6rem] uppercase tracking-[0.12em] text-[color:var(--p-accent)]">{x.type === "layout" ? `Split into ${x.cells.length}` : nameOf(x.type)}</span>
            {!readOnly && <span className="flex gap-1">
              <button type="button" className={small} disabled={!i} aria-label="Move up in this section" onClick={() => swap(i, i - 1)}>↑</button>
              <button type="button" className={small} disabled={i === cell.blocks.length - 1} aria-label="Move down in this section" onClick={() => swap(i, i + 1)}>↓</button>
              <button type="button" className={small} onClick={() => blocks(x.type === "layout" ? cell.blocks.toSpliced(i, 1, ...x.cells.flatMap((c) => c.blocks)) : cell.blocks.filter((y) => y.id !== x.id))}>{x.type === "layout" ? "Undo the split" : "Delete"}</button></span>}
          </div>
          {x.type === "layout" ? <p className="!m-0 text-xs text-[color:var(--p-text-muted)]">Pick one of its sections in the map to fill it.</p>
            : block(x, (p) => blocks(cell.blocks.map((y) => (y.id === x.id ? ({ ...y, ...p } as Block) : y))))}
        </div>
      ))}
      {!readOnly && <div role="group" aria-label="Add to this section" className="flex flex-wrap items-center gap-1"><span className="mr-1 text-xs text-[color:var(--p-text-muted)]">Add</span>
        {CELL_TYPES.map((t) => <button key={t} type="button" className={small} onClick={() => blocks([...cell.blocks, { ...newBlock(t), ...(t === "image" || t === "video" ? { size: 100 } : {}) } as Block])}>{nameOf(t)}</button>)}</div>}
    </div>
  );
}
