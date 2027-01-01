"use client";
import { useEffect, useRef, useState, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent, type WheelEvent as RWheelEvent } from "react";
import { signedUrls } from "@/lib/inventory-client";

const MIN = 1;
const MAX = 6;
const clamp = (s: number) => Math.min(MAX, Math.max(MIN, s));

type View = { s: number; x: number; y: number };
const START: View = { s: 1, x: 0, y: 0 };

/**
 * Full-screen photo viewer. Pinch, scroll wheel, double-tap / double-click or the +/− buttons zoom;
 * drag pans when zoomed; arrows (or ← →) move between photos; Esc, ✕ or a click / tap
 * anywhere outside the photo closes.
 */
export function PhotoViewer({ paths, start = 0, onClose }: { paths: string[]; start?: number; onClose: () => void }) {
  const [i, setI] = useState(Math.min(start, paths.length - 1));
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [view, setView] = useState<View>(START);
  const [dragging, setDragging] = useState(false); // no easing while a finger or mouse moves it
  const box = useRef<HTMLDivElement>(null);
  // Gesture state lives in refs: it changes on every pointer move.
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; mx: number; my: number; v: View } | null>(null);
  const pan = useRef<{ x: number; y: number; v: View } | null>(null);
  const lastTap = useRef(0);
  const img = useRef<HTMLImageElement>(null);
  // The press a click came from: a drag, swipe or pinch that ends off the photo must not close it.
  const press = useRef<{ x: number; y: number; still: boolean } | null>(null);
  const openedAt = useRef(0);
  useEffect(() => { openedAt.current = Date.now(); }, []);

  const path = paths[i]!;
  useEffect(() => {
    let live = true;
    signedUrls(paths).then((u) => { if (live) setUrls(u); }).catch(() => {});
    return () => { live = false; };
  }, [paths]);

  const go = (n: number) => { setI((n + paths.length) % paths.length); setView(START); };

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight" && paths.length > 1) { setI((n) => (n + 1) % paths.length); setView(START); }
      else if (e.key === "ArrowLeft" && paths.length > 1) { setI((n) => (n - 1 + paths.length) % paths.length); setView(START); }
      else if (e.key === "+" || e.key === "=") setView((v) => zoomAt(v, v.s * 1.5, 0, 0));
      else if (e.key === "-") setView((v) => zoomAt(v, v.s / 1.5, 0, 0));
    };
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("keydown", key); document.body.style.overflow = prev; };
  }, [onClose, paths.length]);

  /** A point relative to the middle of the viewer, where the photo's transform origin is. */
  const rel = (cx: number, cy: number) => {
    const r = box.current!.getBoundingClientRect();
    return { x: cx - r.left - r.width / 2, y: cy - r.top - r.height / 2 };
  };

  const down = (e: RPointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setDragging(true);
    if (pts.current.size === 2) {
      const [a, b] = [...pts.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const m = rel((a.x + b.x) / 2, (a.y + b.y) / 2);
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: m.x, my: m.y, v: view };
      pan.current = null;
    } else if (pts.current.size === 1) {
      pan.current = { x: e.clientX, y: e.clientY, v: view };
      // Double-tap (touch) or double-click toggles zoom at that spot.
      const now = Date.now();
      if (now - lastTap.current < 300) {
        const p = rel(e.clientX, e.clientY);
        setView((v) => (v.s > 1.05 ? START : zoomAt(v, 2.5, p.x, p.y)));
        lastTap.current = 0;
      } else lastTap.current = now;
    }
  };
  const move = (e: RPointerEvent) => {
    if (!pts.current.has(e.pointerId)) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pts.current.size >= 2) {
      const [a, b] = [...pts.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const p0 = pinch.current;
      const m = rel((a.x + b.x) / 2, (a.y + b.y) / 2);
      const zoomed = zoomAt(p0.v, p0.v.s * (Math.hypot(a.x - b.x, a.y - b.y) / p0.d), p0.mx, p0.my);
      setView(zoomed.s === 1 ? START : { ...zoomed, x: zoomed.x + m.x - p0.mx, y: zoomed.y + m.y - p0.my });
    } else if (pan.current && view.s > 1) {
      const p0 = pan.current;
      setView({ ...p0.v, x: p0.v.x + e.clientX - p0.x, y: p0.v.y + e.clientY - p0.y });
    }
  };
  const up = (e: RPointerEvent) => {
    const wasPan = pan.current;
    pts.current.delete(e.pointerId);
    if (pts.current.size < 2) pinch.current = null;
    if (pts.current.size === 0) {
      // Not zoomed: a sideways swipe moves to the next / previous photo.
      if (wasPan && view.s <= 1 && paths.length > 1) {
        const dx = e.clientX - wasPan.x;
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(e.clientY - wasPan.y)) go(i + (dx < 0 ? 1 : -1));
      }
      pan.current = null;
      setDragging(false);
    } else if (pts.current.size === 1) {
      const [p] = [...pts.current.values()] as [{ x: number; y: number }];
      pan.current = { x: p.x, y: p.y, v: view };
    }
  };
  const wheel = (e: RWheelEvent) => {
    const p = rel(e.clientX, e.clientY);
    setView((v) => zoomAt(v, v.s * Math.exp(-e.deltaY * 0.0015), p.x, p.y));
  };

  const pressDown = (e: RPointerEvent) => {
    press.current = e.isPrimary ? { x: e.clientX, y: e.clientY, still: true } : null;
  };
  const pressMove = (e: RPointerEvent) => {
    const p = press.current;
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 8) p.still = false;
  };
  /** A click or tap off the photo closes. Waits for the click so a tap can't also hit the page below. */
  const clickAway = (e: RMouseEvent) => {
    const p = press.current;
    press.current = null;
    if (!p?.still || (e.target as Element).closest("button")) return;
    if (Date.now() - openedAt.current < 400) return; // second half of a double-click on the thumbnail
    const r = img.current?.getBoundingClientRect();
    if (r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return;
    onClose();
  };

  const btn = "grid size-11 place-items-center rounded-full bg-black/60 text-xl text-white backdrop-blur hover:bg-black/80";
  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-black/90" role="dialog" aria-modal="true" aria-label="Photo"
      onPointerDownCapture={pressDown} onPointerMoveCapture={pressMove} onClick={clickAway}>
      <div className="flex items-center justify-between gap-2 p-3">
        <span className="font-mono text-xs text-white/70">{paths.length > 1 ? `${i + 1} / ${paths.length}` : ""}</span>
        <div className="flex gap-2">
          <button type="button" className={btn} onClick={() => setView((v) => zoomAt(v, v.s / 1.5, 0, 0))} aria-label="Zoom out" disabled={view.s <= 1}>−</button>
          <button type="button" className={btn} onClick={() => setView((v) => zoomAt(v, v.s * 1.5, 0, 0))} aria-label="Zoom in" disabled={view.s >= MAX}>+</button>
          <button type="button" className={btn} onClick={onClose} aria-label="Close">✕</button>
        </div>
      </div>
      <div ref={box} className="relative min-h-0 flex-1 touch-none select-none overflow-hidden"
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onWheel={wheel}>
        {urls[path] ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img ref={img} src={urls[path]} alt="" draggable={false}
            className="pointer-events-none absolute inset-0 [@media(hover:hover)]:pointer-events-auto m-auto max-h-full max-w-full object-contain"
            style={{ cursor: view.s > 1 ? "grab" : "zoom-in", transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})`, transition: dragging ? "none" : "transform 120ms ease-out" }} />
        ) : (
          <p className="absolute inset-0 grid place-items-center text-sm text-white/70">Loading…</p>
        )}
        {paths.length > 1 && (
          <>
            <button type="button" className={`${btn} absolute left-3 top-1/2 -translate-y-1/2`} onPointerDown={(e) => e.stopPropagation()} onClick={() => go(i - 1)} aria-label="Previous photo">‹</button>
            <button type="button" className={`${btn} absolute right-3 top-1/2 -translate-y-1/2`} onPointerDown={(e) => e.stopPropagation()} onClick={() => go(i + 1)} aria-label="Next photo">›</button>
          </>
        )}
      </div>
      <p className="p-2 text-center text-xs text-white/60">Pinch, scroll or double-tap to zoom · drag to move · click or tap outside the photo to close</p>
    </div>
  );
}

/** Zoom to scale s keeping the point (px, py), relative to the middle, where it is on screen. */
function zoomAt(v: View, s: number, px: number, py: number): View {
  const n = clamp(s);
  if (n === 1) return START;
  const k = n / v.s;
  return { s: n, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
}
