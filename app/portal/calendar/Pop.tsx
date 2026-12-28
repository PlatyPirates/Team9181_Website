"use client";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

export interface Spot { left: number; top: number; right: number; bottom: number }
export const spotOf = (el: Element): Spot => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };

/** A small window beside what was clicked, or a sheet along the bottom of a phone. hover = just a card, nothing in it to click. */
export default function Pop({ spot, label, onClose, children, width = 320, hover = false, clear = false }: { spot: Spot | null; label: string; onClose?: () => void; children: ReactNode; width?: number; hover?: boolean; /** Leaves the page behind a phone's sheet undimmed. */ clear?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const place = () => {
      const w = el.offsetWidth, h = el.offsetHeight, vw = document.documentElement.clientWidth, vh = window.innerHeight;
      if (!spot) return setPos({ left: (vw - w) / 2, top: Math.max(8, (vh - h) / 2) });
      const left = spot.right + 8 + w <= vw - 8 ? spot.right + 8 : spot.left - 8 - w >= 8 ? spot.left - 8 - w : Math.min(Math.max(8, spot.left), vw - w - 8);
      const beside = left >= spot.right || left + w <= spot.left;
      const top = beside ? spot.top - 8 : spot.bottom + 6 + h <= vh - 8 ? spot.bottom + 6 : spot.top - 6 - h;
      setPos({ left, top: Math.max(8, Math.min(top, vh - h - 8)) });
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(el);
    return () => watch.disconnect();
  }, [spot]);
  useEffect(() => {
    if (hover) return;
    const was = document.activeElement as HTMLElement | null;
    box.current?.focus({ preventScroll: true });
    return () => { if (was?.isConnected) was.focus?.({ preventScroll: true }); };
  }, [hover]);
  useEffect(() => {
    if (!onClose) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopImmediatePropagation(); onClose(); } };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [onClose]);

  const card = (
    <div ref={box} tabIndex={-1} role={hover ? "tooltip" : "dialog"} aria-label={label} aria-modal={hover ? undefined : true}
      style={{ "--pop-w": `${width}px`, "--pop-x": `${pos?.left ?? 0}px`, "--pop-y": `${pos?.top ?? 0}px`, visibility: pos ? "visible" : "hidden" } as React.CSSProperties}
      className={`out-pop portal-surface ${hover ? "pointer-events-none z-[45]" : ""}`}>
      {children}
    </div>
  );
  if (hover) return card;
  return (
    <div className={`fixed inset-0 z-[60] ${clear ? "" : "max-sm:bg-black/40"}`} onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>{card}</div>
  );
}

export function PopHead({ title, sub, onClose }: { title: string; sub?: ReactNode; onClose?: () => void }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h3 className="font-display text-lg font-extrabold leading-tight text-[color:var(--p-text)]">{title}</h3>
        {sub && <p className="mb-0! mt-0.5! text-xs text-[color:var(--p-text-muted)]">{sub}</p>}
      </div>
      {onClose && <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 -mt-2 grid size-10 shrink-0 place-items-center text-2xl leading-none text-[color:var(--p-text-muted)] hover:text-[color:var(--p-text)]">×</button>}
    </div>
  );
}
