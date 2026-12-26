"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { nearestSnowStop, SNOW_STOPS, useFestive } from "./FestiveContext";

/** Snowflake button beside the Christmas button: a stepped slider for how much snow falls (and how fast the home tiles pile up). */
export default function SnowAmount({
  hint = "More snow also piles up faster on your home page tiles.",
}: {
  hint?: string | null;
}) {
  const { snow, setSnow } = useFestive();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const step = nearestSnowStop(snow);
  const label = SNOW_STOPS[step].label;

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  // Keep the panel on screen wherever the button sits: right edges line up when
  // there's room, otherwise it slides over, and it opens upward near the bottom.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const p = panel.current;
      const b = box.current?.getBoundingClientRect();
      if (!p || !b) return;
      const edge = 8;
      const maxLeft = document.documentElement.clientWidth - edge - p.offsetWidth;
      const left = Math.max(edge, Math.min(b.right - p.offsetWidth, maxLeft));
      const below = b.bottom + edge + p.offsetHeight + edge <= window.innerHeight;
      const above = b.top - edge - p.offsetHeight >= edge;
      p.style.left = `${left - b.left}px`;
      p.style.top = below || !above ? `${b.height + edge}px` : `${-p.offsetHeight - edge}px`;
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open]);

  return (
    <div ref={box} className="relative shrink-0">
      <button
        type="button"
        aria-expanded={open}
        aria-label={`Snow amount: ${label}`}
        title={`Snow: ${label}`}
        onClick={() => setOpen((o) => !o)}
        className={`flex size-[38px] cursor-pointer items-center justify-center rounded-full border border-[color:var(--p-border-strong)] transition-colors ${
          open ? "bg-[color:var(--p-hint-bg)] text-[color:var(--p-accent)]" : "text-[color:var(--p-text-muted)] hover:text-[color:var(--p-text)]"
        }`}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <path d="M12 2v20M3.3 7l17.4 10M3.3 17l17.4-10M12 2l-2.5 2.5M12 2l2.5 2.5M12 22l-2.5-2.5M12 22l2.5-2.5" />
        </svg>
      </button>
      {open && (
        <div ref={panel} className="portal-surface absolute left-0 top-full z-50 w-60 max-w-[calc(100vw-16px)] rounded-xl border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] p-3 shadow-[0_10px_30px_rgba(0,0,0,0.35)]">
          <label className="flex items-center justify-between font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">
            Snow
            <span className="text-[color:var(--p-text)]">
              {label}
              {snow > 0 && <span className="ml-1.5 normal-case tracking-normal text-[color:var(--p-text-muted)]">· {snow.toLocaleString()} flakes</span>}
            </span>
          </label>
          <input
            type="range"
            min={0}
            max={SNOW_STOPS.length - 1}
            step={1}
            value={step}
            onChange={(e) => setSnow(SNOW_STOPS[Number(e.target.value)].flakes)}
            aria-label="How much snow"
            aria-valuetext={`${label}, ${snow} flakes`}
            className="mt-2 w-full accent-[color:var(--p-accent)]"
          />
          {hint && <p className="mt-1 text-xs text-[color:var(--p-text-muted)]">{hint}</p>}
        </div>
      )}
    </div>
  );
}
