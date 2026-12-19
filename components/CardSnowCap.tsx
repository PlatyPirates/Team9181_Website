"use client";
import { useEffect, useRef } from "react";
import { snowBuildSeconds, useFestive } from "./FestiveContext";

const MELT = "transform 500ms ease-in, opacity 500ms ease-in";
const build = (snow: number) => {
  const s = snowBuildSeconds(snow);
  return `transform ${s}s linear, opacity ${s}s linear`;
};

/**
 * Snowdrift that slowly piles up on top of a home-page app card (~90s at the
 * default snow amount; faster with more snow from the header slider). Hovering
 * the card shakes it, melts it away and restarts the pile-up once the pointer
 * leaves. Sits on the card's wrapper (not the link), so it never blocks clicks.
 *
 * Geometry: the box is 20px tall and starts 16px above the card, so the drift's
 * flat base (y=16 of 20) rests exactly on the card's top edge, and its rounded
 * ends hang 4px down over the card's rounded corners.
 */
export default function CardSnowCap() {
  const { on, snow } = useFestive();
  const cap = useRef<HTMLDivElement>(null);
  const shake = useRef<HTMLDivElement>(null);
  const snowRef = useRef(snow);
  const hovering = useRef(false);

  // A new slider value re-times a cap that is still piling up.
  useEffect(() => {
    snowRef.current = snow;
    const el = cap.current;
    if (!el || hovering.current || el.dataset.ready !== "1") return;
    el.style.transition = build(snow);
    el.style.transform = "scaleY(1)";
    el.style.opacity = "1";
  }, [snow]);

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
    const raf = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        el.dataset.ready = "1";
        set(build(snowRef.current), 1);
      }),
    );
    const enter = () => {
      hovering.current = true;
      shake.current?.classList.remove("festive-shake");
      void shake.current?.offsetWidth; // restart the shake
      shake.current?.classList.add("festive-shake");
      window.clearTimeout(timer);
      timer = window.setTimeout(() => set(MELT, 0), 250);
    };
    const leave = () => {
      hovering.current = false;
      window.clearTimeout(timer);
      // Start from nothing again once it has melted.
      timer = window.setTimeout(() => set(build(snowRef.current), 1), 520);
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

  if (!on || snow === 0) return null;
  return (
    <div
      ref={cap}
      aria-hidden="true"
      className="pointer-events-none absolute -left-[1px] -right-[1px] top-[-16px] z-[5] h-5 opacity-0"
      style={{ transformOrigin: "50% 80%" }}
    >
      <div ref={shake} className="h-full w-full">
        <svg viewBox="0 0 200 20" preserveAspectRatio="none" className="h-full w-full drop-shadow-[0_1px_1px_rgba(0,0,0,0.25)]">
          {/* shaded underside */}
          <path d="M0 20C0 15 3 12.5 8 12C14 7.5 24 6.5 32 9.5C40 5 54 5 62 8.5C72 4 86 4 96 7.5C106 3 122 4 130 7.5C140 4 154 5 162 8.5C172 6 186 7 192 12C197 12.5 200 15 200 20C196 17.5 190 16.5 184 16.5H16C10 16.5 4 17.5 0 20Z" fill="#cbd5e1" />
          {/* snow */}
          <path d="M1.5 18C1.5 14 4 11.5 8.5 11C14.5 6 24 5 32 8C40 3 54 3 62 6.5C72 1.5 86 1.5 96 5C106 0.5 122 1.5 130 5C140 1.5 154 2.5 162 6.5C172 4 186 5 191.5 11C196 11.5 198.5 14 198.5 18C195 15.5 189 14.5 183 14.5H17C11 14.5 5 15.5 1.5 18Z" fill="#f8fafc" />
        </svg>
      </div>
    </div>
  );
}
