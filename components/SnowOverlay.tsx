"use client";
import { useEffect, useMemo, useState } from "react";
import { useFestive } from "./FestiveContext";

// Falling snow over the portal, all CSS animation (transform only), which the
// browser runs off the main thread: the snow keeps falling even while the page
// is busy, e.g. loading an app after a tile is hovered or clicked.
// Never catches clicks. Amount follows the header slider.
//
// Up to 200 flakes are drawn one by one, each with its own speed and drift.
// Heavier snow (up to 4,800 at Blizzard) adds "snow sheets": full-screen layers
// tiled with ~1,150 flakes each that slide down together. One sheet costs about
// what one flake does, so a blizzard stays smooth.

type Flake = { x: number; r: number; o: number; fall: number; delay: number; sway: number; swayDur: number };

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const SINGLE_MAX = 200;
const PER_SHEET = 1150; // flakes per sheet on a 1280×800 screen
const SHEETS_MAX = 4;

const rand = seeded(1225);
const FLAKES: Flake[] = Array.from({ length: SINGLE_MAX }, () => {
  const fall = 12 + rand() * 18; // seconds to cross the screen: gentle, varied speeds
  return {
    x: rand() * 100,
    r: 0.8 + rand() * 1.7, // radius 0.8–2.5px
    o: 0.35 + rand() * 0.5,
    fall,
    delay: -rand() * fall, // start mid-fall so the screen isn't empty at first
    sway: 6 + rand() * 22, // px of sideways drift
    swayDur: 3 + rand() * 4,
  };
});

/** One sheet's tile: size, how long it takes to slide one tile down, and its dots. */
type Sheet = { size: number; fall: number; dots: { x: number; y: number; r: number; o: number }[] };
const srand = seeded(2512);
const SHEETS: Sheet[] = Array.from({ length: SHEETS_MAX }, (_, i) => {
  const size = 220 + i * 37; // different tile sizes so the repeat doesn't line up
  const n = Math.round((PER_SHEET * size * size) / (1280 * 800));
  return {
    size,
    fall: size / (28 + srand() * 40), // 28–68 px per second
    dots: Array.from({ length: n }, () => ({ x: srand() * size, y: srand() * size, r: 0.7 + srand() * 1.5, o: 0.3 + srand() * 0.5 })),
  };
});

function sheetImage(s: Sheet, color: string) {
  const dots = s.dots.map((d) => `<circle cx='${d.x.toFixed(1)}' cy='${d.y.toFixed(1)}' r='${d.r.toFixed(2)}' fill-opacity='${d.o.toFixed(2)}'/>`).join("");
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${s.size}' height='${s.size}'><g fill='${color}'>${dots}</g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

export default function SnowOverlay({ color = "#f8fafc" }: { color?: string }) {
  const { snow } = useFestive(); // flakes on screen, from the header slider
  const [motionOk, setMotionOk] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setMotionOk(!mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  const images = useMemo(() => SHEETS.map((s) => sheetImage(s, color)), [color]);

  const total = snow;
  const singles = Math.min(SINGLE_MAX, total);
  const sheets = Math.min(SHEETS_MAX, Math.round(Math.max(0, total - SINGLE_MAX) / PER_SHEET));
  if (!motionOk || total === 0) return null;
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-30 overflow-hidden">
      {SHEETS.slice(0, sheets).map((s, i) => (
        <div
          key={`s${i}`}
          className="festive-sheet absolute inset-x-0 bottom-0"
          style={{
            top: -s.size,
            backgroundImage: images[i],
            backgroundSize: `${s.size}px ${s.size}px`,
            backgroundPosition: `${(i * 97) % s.size}px 0`,
            ["--tile" as string]: `${s.size}px`,
            animationDuration: `${s.fall}s`,
          }}
        />
      ))}
      {FLAKES.slice(0, singles).map((f, i) => (
        <span
          key={i}
          className="festive-flake absolute top-0"
          style={{ left: `${f.x}%`, animationDuration: `${f.fall}s`, animationDelay: `${f.delay}s` }}
        >
          <span
            className="festive-flake-sway block rounded-full"
            style={{
              width: f.r * 2,
              height: f.r * 2,
              background: color,
              opacity: f.o,
              ["--sway" as string]: `${f.sway}px`,
              animationDuration: `${f.swayDur}s`,
              animationDelay: `${-f.swayDur * (i % 5) / 5}s`,
            }}
          />
        </span>
      ))}
    </div>
  );
}
