"use client";
// The snapping grid. Drag a widget by its bar (or anywhere on it with a mouse), pull its corner to size it, or use the arrow keys.
// Everything else moves out of the way as you go and closes up when you let go.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { COLS, MAX_H, MIN_H, SIZES, settle, titleOf, type Box, type Item, type Size } from "@/lib/dashboard";

type Placed = { id: string } & Box;
interface Drag { id: string; kind: "move" | "size"; px: number; py: number; from: Placed; at: Placed[]; now: Placed[]; dx: number; dy: number; scroll: number }

/** Moves or sizes one widget by a step, skipping steps that would only fall back into place. */
function nudge(at: Placed[], id: string, dx: number, dy: number, dw: number, dh: number, cols: number): Placed[] {
  const was = at.find((p) => p.id === id)!;
  for (let n = 1; n <= 24; n++) {
    const w = Math.min(cols, Math.max(1, was.w + dw)), t = { ...was, w, h: Math.min(MAX_H, Math.max(MIN_H, was.h + dh)), x: Math.min(cols - w, Math.max(0, was.x + dx)), y: Math.max(0, was.y + dy * n) };
    const next = settle(settle(at.map((p) => (p.id === id ? t : p)), id)), q = next.find((p) => p.id === id)!;
    if (q.x !== was.x || q.y !== was.y || q.w !== was.w || q.h !== was.h) return next;
    if (!dy) break;
  }
  return at;
}

export default function Grid({ items, at, size, phone, editing, flash, onPlace, render, tools }: {
  items: Item[]; at: Placed[]; size: Size; phone: boolean; editing: boolean; flash: string | null;
  onPlace: (at: Placed[]) => void;
  render: (item: Item) => ReactNode;
  /** The buttons a widget has while editing. */
  tools: (item: Item) => ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [drag, setDrag] = useState<Drag | null>(null);
  const live = useRef<Drag | null>(null), stop = useRef<(() => void) | null>(null);
  const [said, setSaid] = useState("");
  const cols = phone ? COLS.phone : COLS.wide, { row, gap, px } = SIZES[size];

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const o = new ResizeObserver(() => setWidth(el.clientWidth));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  useEffect(() => () => stop.current?.(), []);
  useEffect(() => { if (flash) box.current?.querySelector(`[data-w="${flash}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [flash]);

  const cw = (width - gap * (cols - 1)) / cols;
  const rect = (b: Box) => ({ left: b.x * (cw + gap), top: b.y * (row + gap), width: b.w * cw + (b.w - 1) * gap, height: b.h * row + (b.h - 1) * gap });
  const shown = drag?.now ?? at;
  const rows = shown.reduce((n, p) => Math.max(n, p.y + p.h), 0);

  const begin = (e: RPointerEvent, id: string, kind: Drag["kind"]) => {
    if (e.button !== 0 || live.current) return;
    e.preventDefault(); e.stopPropagation();
    const from = at.find((p) => p.id === id)!, first = { x: e.clientX, y: e.clientY };
    const d: Drag = { id, kind, px: e.clientX, py: e.clientY, from, at, now: at, dx: 0, dy: 0, scroll: window.scrollY };
    live.current = d;
    let frame = 0, last = first;
    const work = () => {
      frame = requestAnimationFrame(work);
      // Near the top or bottom of the screen, the page follows.
      const edge = 70, h = window.innerHeight, push = last.y < edge + 61 ? last.y - edge - 61 : last.y > h - edge ? last.y - h + edge : 0;
      if (push && (last.x !== first.x || last.y !== first.y)) window.scrollBy(0, push * 0.2);
      const dx = last.x - first.x, dy = last.y - first.y + window.scrollY - d.scroll;
      if (dx === d.dx && dy === d.dy) return;
      d.dx = dx; d.dy = dy;
      const cx = Math.round(dx / (cw + gap)), cy = Math.round(dy / (row + gap));
      const t = kind === "move" ? { ...from, x: Math.min(cols - from.w, Math.max(0, from.x + cx)), y: Math.max(0, from.y + cy) }
        : { ...from, w: Math.min(cols - from.x, Math.max(phone ? 1 : 2, from.w + cx)), h: Math.min(MAX_H, Math.max(MIN_H, from.h + cy)) };
      d.now = settle(settle(at.map((p) => (p.id === id ? t : p)), id));
      setDrag({ ...d });
    };
    const mv = (ev: PointerEvent) => { if (ev.pointerId === e.pointerId) last = { x: ev.clientX, y: ev.clientY }; };
    const end = (keep: boolean) => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", fin); window.removeEventListener("pointercancel", drop); window.removeEventListener("keydown", esc, true);
      stop.current = null; live.current = null; setDrag(null);
      if (keep && JSON.stringify(d.now) !== JSON.stringify(at)) onPlace(d.now);
    };
    const fin = (ev: PointerEvent) => { if (ev.pointerId === e.pointerId) end(true); };
    const drop = (ev: PointerEvent) => { if (ev.pointerId === e.pointerId) end(false); };
    const esc = (ev: globalThis.KeyboardEvent) => { if (ev.key === "Escape") { ev.stopPropagation(); end(false); } };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", fin); window.addEventListener("pointercancel", drop); window.addEventListener("keydown", esc, true);
    stop.current = () => end(false);
    frame = requestAnimationFrame(work);
  };

  const keys = (e: KeyboardEvent, item: Item) => {
    const s = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (!s) return;
    e.preventDefault();
    const next = e.shiftKey ? nudge(at, item.id, 0, 0, s[0], s[1], cols) : nudge(at, item.id, s[0], s[1], 0, 0, cols), q = next.find((p) => p.id === item.id)!;
    if (next !== at) onPlace(next);
    setSaid(`${titleOf(item)}: column ${q.x + 1}, row ${q.y + 1}, ${q.w} wide, ${q.h} tall`);
  };

  return (
    <div ref={box} className="relative" style={{ height: rows ? rows * (row + gap) - gap + (editing ? row * 3 : 0) : 0, fontSize: px }} {...(editing ? { "data-noswipe": "" } : {})}>
      {editing && width > 0 && (
        // Faint columns, so it's clear where things will land.
        <div aria-hidden className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${cols},1fr)`, columnGap: gap }}>
          {Array.from({ length: cols }, (_, i) => <span key={i} className="rounded-md bg-[color:var(--p-hint-bg)] opacity-60" />)}
        </div>
      )}
      {drag && <div aria-hidden className="absolute rounded-[14px] border-2 border-dashed border-[color:var(--p-accent)] bg-[color:var(--p-hint-bg)]" style={rect(shown.find((p) => p.id === drag.id)!)} />}
      {/* In reading order, so Tab and screen readers go through the page the way it looks. */}
      {width > 0 && [...items].sort((a, b) => { const p = at.find((x) => x.id === a.id)!, q = at.find((x) => x.id === b.id)!; return p.y - q.y || p.x - q.x; }).map((item) => {
        const held = drag?.id === item.id ? drag : null, r = rect(held ? held.from : shown.find((p) => p.id === item.id)!);
        if (held?.kind === "move") { r.left += held.dx; r.top += held.dy; }
        if (held?.kind === "size") { r.width = Math.max(60, r.width + held.dx); r.height = Math.max(row, r.height + held.dy); }
        return (
          <section key={item.id} data-w={item.id} aria-label={titleOf(item)}
            className={`absolute ${held ? "z-20 opacity-95 shadow-2xl" : `transition-[left,top,width,height] duration-200 motion-reduce:transition-none ${editing ? "" : "duration-0"}`} ${flash === item.id ? "rounded-[14px] outline-3 outline-offset-2 outline-[color:var(--p-accent)]" : ""}`} style={r}>
            {render(item)}
            {editing && (
              <div onPointerDown={(e) => { if (e.pointerType === "mouse" && !(e.target as Element).closest("button")) begin(e, item.id, "move"); }}
                className={`absolute inset-0 z-10 rounded-[14px] border-2 border-[color:var(--p-accent)] bg-[color:var(--p-surface)]/25 ${held ? "cursor-grabbing" : "cursor-grab"}`}>
                <div className="portal-surface absolute inset-x-0 top-0 flex h-9 items-center rounded-t-xl border-b border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] text-[13px]">
                  <button type="button" onPointerDown={(e) => begin(e, item.id, "move")} onKeyDown={(e) => keys(e, item)}
                    aria-label={`Move ${titleOf(item)}. Arrow keys move it, Shift with arrow keys sizes it.`}
                    className="flex h-full min-w-0 flex-1 cursor-grab touch-none items-center gap-1.5 px-2 text-left font-semibold text-[color:var(--p-text)]">
                    <span aria-hidden className="text-[color:var(--p-text-muted)]">⠿</span><span className="truncate">{titleOf(item)}</span>
                  </button>
                  {tools(item)}
                </div>
                <button type="button" tabIndex={-1} aria-hidden onPointerDown={(e) => begin(e, item.id, "size")} className="absolute bottom-0 right-0 grid size-10 cursor-nwse-resize touch-none place-items-end p-1.5 text-[color:var(--p-accent)]">
                  <svg viewBox="0 0 16 16" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M14 4v10H4M14 9v5H9" /></svg>
                </button>
              </div>
            )}
          </section>
        );
      })}
      <p role="status" className="sr-only">{said}</p>
    </div>
  );
}
