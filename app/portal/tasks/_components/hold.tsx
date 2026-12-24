"use client";
// Deleting takes holding the button down, so nothing goes by accident. The team admin sets how long, under Admin → Settings.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { btnGhost } from "./bits";
import { useTasks } from "./shell";

/** Fills up while it's held (mouse, finger, Space or Enter) and runs `onHeld` when it's full. Letting go early does nothing. */
export function HoldButton({ children = "Hold to delete", busyLabel = "Deleting…", busy, disabled, onHeld, className = "" }: {
  children?: ReactNode; busyLabel?: string; busy?: boolean; disabled?: boolean; onHeld: () => void; className?: string;
}) {
  const { boot } = useTasks();
  const ms = boot.settings.hold_ms ?? 2000;
  const bar = useRef<HTMLSpanElement>(null);
  const frame = useRef(0);
  const byKey = useRef(false);
  const [holding, setHolding] = useState(false);
  const [early, setEarly] = useState(false);
  const fill = (n: number) => { if (bar.current) bar.current.style.transform = `scaleX(${n})`; };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const stop = () => {
    if (!frame.current) return;
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    fill(0); setHolding(false); setEarly(true);
  };
  const start = () => {
    if (frame.current || busy || disabled) return;
    const from = performance.now();
    setHolding(true); setEarly(false);
    const step = () => {
      const n = Math.min(1, (performance.now() - from) / ms);
      fill(n);
      if (n < 1) { frame.current = requestAnimationFrame(step); return; }
      frame.current = 0;
      fill(0); setHolding(false);
      onHeld();
    };
    frame.current = requestAnimationFrame(step);
  };
  const isPress = (e: KeyboardEvent) => e.key === " " || e.key === "Enter";
  const secs = ms / 1000;
  return (
    <button type="button" disabled={busy || disabled} title={`Hold for ${secs} second${secs === 1 ? "" : "s"}`}
      onPointerDown={(e) => { if (e.button === 0) { byKey.current = false; start(); } }} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onBlur={() => { if (byKey.current) stop(); }} onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => { if (isPress(e)) { e.preventDefault(); if (!e.repeat) { byKey.current = true; start(); } } }} onKeyUp={(e) => { if (isPress(e)) { e.preventDefault(); stop(); } }}
      className={`relative touch-none select-none overflow-hidden rounded-lg bg-[#b91c1c] px-4 py-2 font-semibold text-white [-webkit-touch-callout:none] disabled:opacity-60 ${className}`}>
      <span ref={bar} aria-hidden className="absolute inset-0 origin-left bg-[#450a0a]" style={{ transform: "scaleX(0)" }} />
      <span className="relative">{busy ? busyLabel : holding ? "Keep holding…" : children}</span>
      <span role="status" className="sr-only">{early && !holding ? `Not deleted. Hold for ${secs} seconds.` : ""}</span>
    </button>
  );
}

/** "Are you sure?" with a button to hold. Esc or Cancel backs out. */
export function HoldConfirm({ title, children, label, busy, onConfirm, onCancel }: { title: ReactNode; children?: ReactNode; label?: string; busy?: boolean; onConfirm: () => void; onCancel: () => void }) {
  const cancel = useRef(onCancel);
  useEffect(() => { cancel.current = onCancel; }, [onCancel]);
  useEffect(() => {
    // Capture phase, so Esc closes only this and not the Sheet underneath.
    const k = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape") { e.stopImmediatePropagation(); cancel.current(); } };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, []);
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-black/60 p-4" onClick={(e) => { e.stopPropagation(); onCancel(); }}>
      <div role="alertdialog" aria-modal="true" aria-label={typeof title === "string" ? title : undefined} onClick={(e) => e.stopPropagation()}
        className="portal-surface max-h-[90vh] w-full max-w-sm overflow-y-auto rounded-2xl border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] p-4 shadow-2xl">
        <h2 className="font-display text-lg font-bold text-[color:var(--p-text)]">{title}</h2>
        {children && <div className="mt-2 text-sm text-[color:var(--p-text-muted)]">{children}</div>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className={btnGhost} onClick={onCancel} autoFocus>Cancel</button>
          <HoldButton busy={busy} onHeld={onConfirm}>{label}</HoldButton>
        </div>
      </div>
    </div>
  );
}
