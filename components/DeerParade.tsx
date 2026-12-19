"use client";
import { useEffect, useRef, useState } from "react";

// Deer that wander through the open middle of the winter forest footer. Each
// visit is random: one deer, a small group or a herd; walking or galloping;
// left-to-right or right-to-left. They stop in the clearing to graze (a herd
// stays longer), then move on. Legs move while walking/galloping and stand
// still while grazing. Nothing runs when the device asks for reduced motion.

type Gait = "walk" | "gallop";
type DeerSpec = { dx: number; dy: number; scale: number; legDelay: number; lookDur: number; lookDelay: number; buck: boolean };
type Visit = { id: number; gait: Gait; dir: 1 | -1; grazeMs: number; deer: DeerSpec[]; width: number; stop: boolean };
type Phase = "move" | "graze";

const DEER_W = 64; // px, at scale 1
// Walk speed is matched to the leg cycle in globals.css (.deer-walk / .deer-gallop), so hooves don't slide.
const SPEED: Record<Gait, number> = { walk: 50, gallop: 260 }; // px per second

const between = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)];

let nextId = 1;
function makeVisit(): Visit {
  const kind = pick(["single", "single", "group", "group", "herd"] as const);
  const count = kind === "single" ? 1 : kind === "group" ? Math.round(between(2, 4)) : Math.round(between(5, 8));
  const gait: Gait = Math.random() < (kind === "herd" ? 0.3 : 0.4) ? "gallop" : "walk";
  const deer: DeerSpec[] = [];
  let x = 0;
  for (let i = 0; i < count; i++) {
    const scale = between(0.78, 1.05) * (i > 0 && Math.random() < 0.25 ? 0.75 : 1); // the odd fawn
    deer.push({
      dx: x,
      dy: kind === "herd" ? between(-3, 3) : 0,
      scale,
      legDelay: -between(0, 1),
      lookDur: between(5, 9),
      lookDelay: -between(0, 6),
      buck: scale > 0.9 && Math.random() < 0.5,
    });
    x += DEER_W * scale * between(0.65, 1.05);
  }
  const width = x + DEER_W * 0.4;
  // A herd lingers; gallopers sometimes just race straight through.
  const stop = gait === "walk" || Math.random() < 0.5;
  const grazeMs = kind === "herd" ? between(9000, 13000) : kind === "group" ? between(5000, 7000) : between(4000, 5000);
  return { id: nextId++, gait, dir: Math.random() < 0.5 ? 1 : -1, grazeMs, deer, width, stop };
}

function Deer({ spec, gait, dir }: { spec: DeerSpec; gait: Gait; dir: 1 | -1 }) {
  const leg = (x: number, phase: "a" | "b", back: boolean) => (
    <path
      d={`M${x} 32 L${x + (back ? -0.6 : 0.6)} 41 L${x} 50`}
      className={`deer-leg deer-leg-${phase}`}
      style={{ transformOrigin: `${x}px 32px`, animationDelay: `${spec.legDelay + (phase === "b" ? (gait === "gallop" ? -0.08 : -0.26) : 0)}s` }}
      fill="none"
      stroke="#07170f"
      strokeWidth="2.5"
      strokeLinecap="round"
    />
  );
  // Walking: diagonal pairs swing together. Galloping: front pair, then back pair.
  const [backL, backR, frontL, frontR] = gait === "walk" ? (["a", "b", "b", "a"] as const) : (["a", "a", "b", "b"] as const);
  return (
    <div
      className="absolute bottom-0"
      style={{ left: spec.dx, transform: `translateY(${spec.dy}px) scale(${spec.scale * dir}, ${spec.scale})`, transformOrigin: "bottom center" }}
    >
      <svg viewBox="0 0 64 52" className="h-14 w-16 overflow-visible" fill="#07170f" aria-hidden="true">
        <g className="deer-body">
          {leg(18, backL, true)}
          {leg(22.5, backR, true)}
          {leg(36, frontL, false)}
          {leg(40, frontR, false)}
          <ellipse cx="29" cy="29.5" rx="15" ry="7.5" />
          <path d="M15 27l-4.5-3 1 4.5z" />
          <g
            className="deer-head"
            style={{ transformOrigin: "40px 27px", animationDuration: `${spec.lookDur}s`, animationDelay: `${spec.lookDelay}s` }}
          >
            <path d="M37 26l5-13 5 1-4 14z" />
            <path d="M43 12c3-2 8-1 10 1l-1 3c-3 0-6 0-9-1z" />
            <path d="M44 13l-4-2 2 3z" />
            {spec.buck && (
              <path d="M44 11c-1-4-4-6-6-9M42 6l-4-1M46 11c1-4 4-6 7-8M50 5l3-3" fill="none" stroke="#07170f" strokeWidth="1.3" strokeLinecap="round" />
            )}
          </g>
        </g>
      </svg>
    </div>
  );
}

export default function DeerParade() {
  const [visit, setVisit] = useState<Visit | null>(null);
  const [phase, setPhase] = useState<Phase>("move");
  const box = useRef<HTMLDivElement>(null);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const later = (fn: () => void, ms: number) => timers.current.push(window.setTimeout(fn, ms));
    later(() => setVisit(makeVisit()), between(3000, 8000));
    const list = timers.current;
    return () => list.forEach((t) => window.clearTimeout(t));
  }, []);

  // Drive one visit: walk in to the middle, graze, walk out, then wait for the next one.
  useEffect(() => {
    const el = box.current;
    if (!visit || !el) return;
    const later = (fn: () => void, ms: number) => timers.current.push(window.setTimeout(fn, ms));
    const vw = window.innerWidth;
    const start = visit.dir > 0 ? -visit.width - 20 : vw + 20;
    const mid = vw / 2 - visit.width / 2;
    const end = visit.dir > 0 ? vw + 20 : -visit.width - 20;
    const speed = SPEED[visit.gait];
    const go = (x: number, ms: number) => {
      el.style.transition = `transform ${ms}ms linear`;
      el.style.transform = `translateX(${x}px)`;
    };
    el.style.transition = "none";
    el.style.transform = `translateX(${start}px)`;
    setPhase("move");
    void el.offsetWidth;
    const done = () => {
      setVisit(null);
      later(() => setVisit(makeVisit()), between(14000, 32000));
    };
    if (!visit.stop) {
      const ms = (Math.abs(end - start) / speed) * 1000;
      go(end, ms);
      later(done, ms + 200);
      return;
    }
    const inMs = (Math.abs(mid - start) / speed) * 1000;
    const outMs = (Math.abs(end - mid) / speed) * 1000;
    go(mid, inMs);
    later(() => setPhase("graze"), inMs);
    later(() => {
      setPhase("move");
      go(end, outMs);
    }, inMs + visit.grazeMs);
    later(done, inMs + visit.grazeMs + outMs + 200);
  }, [visit]);

  if (!visit) return null;
  const grazing = phase === "graze";
  return (
    <div
      ref={box}
      className={`festive-motion absolute bottom-1 left-0 hidden sm:block deer-${visit.gait}${grazing ? " deer-grazing" : ""}`}
      style={{ width: visit.width, height: 56 }}
    >
      {visit.deer.map((d, i) => (
        <Deer key={`${visit.id}-${i}`} spec={d} gait={visit.gait} dir={visit.dir} />
      ))}
    </div>
  );
}
