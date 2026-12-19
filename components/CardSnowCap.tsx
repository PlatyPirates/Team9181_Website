"use client";
import { useEffect, useRef } from "react";
import { useFestive } from "./FestiveContext";

const BUILD = "transform 90s linear, opacity 90s linear";
const MELT = "transform 500ms ease-in, opacity 500ms ease-in";

/**
 * Snowdrift that slowly piles up (~90s) on top of a home-page app card. Hovering
 * the card shakes it, melts it away and restarts the pile-up once the pointer leaves.
 * Sits on the card's wrapper (not the link), so it never blocks clicks.
 */
export default function CardSnowCap() {
  const on = useFestive();
  const cap = useRef<HTMLDivElement>(null);
  const shake = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = cap.current;
    const card = el?.parentElement;
    if (!el || !card) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const set = (t: string, v: number) => {
      el.style.transition = t;
      el.style.transform = `scaleY(${v})`;
      el.style.opacity = String(v);
    };
    if (reduce) {
      set("none", 1); // a settled cap, no build-up or melting
      return;
    }
    let timer = 0;
    set("none", 0);
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => set(BUILD, 1)));
    const enter = () => {
      shake.current?.classList.remove("festive-shake");
      void shake.current?.offsetWidth; // restart the shake
      shake.current?.classList.add("festive-shake");
      window.clearTimeout(timer);
      timer = window.setTimeout(() => set(MELT, 0), 250);
    };
    const leave = () => {
      window.clearTimeout(timer);
      // Start from nothing again once it has melted.
      timer = window.setTimeout(() => set(BUILD, 1), 520);
    };
    card.addEventListener("mouseenter", enter);
    card.addEventListener("mouseleave", leave);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      card.removeEventListener("mouseenter", enter);
      card.removeEventListener("mouseleave", leave);
    };
  }, [on]);

  if (!on) return null;
  return (
    <div ref={cap} aria-hidden="true" className="pointer-events-none absolute -top-2 left-0 right-0 z-[5] h-4 origin-bottom opacity-0">
      <div ref={shake} className="h-full w-full">
        <svg viewBox="0 0 200 16" preserveAspectRatio="none" className="h-full w-full drop-shadow-[0_1px_1px_rgba(0,0,0,0.2)]">
          <path d="M4 16C2 12 6 9 12 9c4-4 12-5 18-2 6-5 16-5 22-1 5-3 13-3 18 1 7-5 18-5 25-1 6-4 15-4 21 0 6-5 17-6 24-1 6-3 14-3 19 1 7-4 16-3 21 2 6 0 10 3 8 8z" fill="#cbd5e1" />
          <path d="M5 13C4 10 8 7 13 7.5c4-4 12-4.5 17-1.5 6-4.5 16-4.5 22-.5 5-3 12-3 17 .5 7-4.5 18-4.5 25-.5 6-3.5 14-3.5 20 0 6-4.5 16-5 23-.5 6-2.5 13-2.5 18 1 7-3 15-2 20 2 5 .5 9 2.5 7 6z" fill="#f8fafc" />
        </svg>
      </div>
    </div>
  );
}
