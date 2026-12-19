"use client";
import { useCallback, useEffect, useRef, useState } from "react";

// Deer crossing the open middle of the winter forest footer.
//
// Crossings (one at a time, ~5s after load, then 35–45s after the last one leaves):
//   A  a solo stag walks across, maybe stopping once to look up, alert
//   B  a doe, then 2.2–3s later her fawn; the doe grazes in the clearing, the fawn
//      waits nearby and bounds to catch up when she moves on
//   C  now and then, a solo doe or a solo fawn
// A and B take turns; C sometimes takes a turn instead.
//
// No sliding hooves: a requestAnimationFrame loop moves each deer, and its leg
// cycle advances from the distance it actually covered (distance / stride
// length). A planted foot is pinned to the ground and each leg is solved with
// two-segment inverse kinematics, so a hoof on the ground never moves.
// Reduced motion: one doe stands still beside the left-hand trees.

export type DeerVariant = "stag" | "doe" | "fawn";
type State = "walking" | "galloping" | "grazing" | "alert";
type GaitName = "walking" | "galloping";

// ---- Rig ---------------------------------------------------------------------
// Local units: 1 unit = 1px at scale 1. Ground is y = 0, x = 0 is the deer's
// center, facing +x. The torso is drawn relative to the hip line (y = 0 there).

type Rig = { scale: number; U: number; L: number; hipY: number; hind: number; front: number; snout: number; ear: number; neckW: number; antlers: boolean };

const RIGS: Record<DeerVariant, Rig> = {
  stag: { scale: 1, U: 13, L: 15, hipY: -27, hind: -16, front: 14, snout: 41, ear: 1, neckW: 1.25, antlers: true },
  doe: { scale: 0.9, U: 13, L: 15, hipY: -27, hind: -16, front: 14, snout: 40, ear: 1.35, neckW: 1, antlers: false },
  // Fawn: longer legs for its size, shorter snout.
  fawn: { scale: 0.62, U: 15.5, L: 17.5, hipY: -32, hind: -15, front: 13, snout: 36, ear: 1.3, neckW: 0.95, antlers: false },
};

const INK = "#07170f";

type Gait = { stride: number; stance: number; lift: number; offsets: readonly number[] };
const GAIT: Record<GaitName, Gait> = {
  // offsets: near hind, far hind, near front, far front
  walking: { stride: 44, stance: 0.66, lift: 4, offsets: [0, 0.5, 0.25, 0.75] },
  galloping: { stride: 88, stance: 0.38, lift: 9, offsets: [0, 0.12, 0.5, 0.62] },
};

/** Where a foot is, relative to its hip, at a point in the stride (0–1). */
function footAt(t: number, g: Gait): [number, number] {
  const reach = (g.stride * g.stance) / 2; // half the ground the foot covers while planted
  t = ((t % 1) + 1) % 1;
  // Planted: moves back relative to the body exactly as fast as the body moves on, so it stays put on the ground.
  if (t < g.stance) return [reach - (t / g.stance) * 2 * reach, 0];
  const u = (t - g.stance) / (1 - g.stance);
  return [-reach + u * 2 * reach, -g.lift * Math.sin(Math.PI * u)]; // swinging forward through the air
}

/** Two-segment IK: the knee point for a hip, a foot, segment lengths and which way the joint bends (+1 forward). */
function knee(hx: number, hy: number, fx: number, fy: number, U: number, L: number, bend: 1 | -1): [number, number] {
  const dx = fx - hx;
  const dy = fy - hy;
  const d = Math.max(0.01, Math.min(Math.hypot(dx, dy), U + L - 0.01));
  const base = Math.atan2(dy, dx);
  const a = Math.acos(Math.max(-1, Math.min(1, (U * U + d * d - L * L) / (2 * U * d))));
  const k1: [number, number] = [hx + U * Math.cos(base + a), hy + U * Math.sin(base + a)];
  const k2: [number, number] = [hx + U * Math.cos(base - a), hy + U * Math.sin(base - a)];
  return (k1[0] - k2[0]) * bend > 0 ? k1 : k2;
}

/** The deer silhouette. The leg lines and the torso/neck/head groups are moved by the animation loop through `bind`. */
export function DeerSilhouette({ variant, bind }: { variant: DeerVariant; bind?: (part: string, el: SVGElement | null) => void }) {
  const r = RIGS[variant];
  const ref = (part: string) => (el: SVGElement | null) => bind?.(part, el);
  const nw = r.neckW;
  const leg = (i: number) => (
    <g key={i} stroke={INK} strokeLinecap="round">
      <line ref={ref(`u${i}`)} strokeWidth={variant === "fawn" ? 3.4 : 4.4} />
      <line ref={ref(`l${i}`)} strokeWidth={variant === "fawn" ? 2 : 2.5} />
    </g>
  );
  return (
    <svg viewBox="-45 -95 90 97" width={90} height={97} className="block overflow-visible" aria-hidden="true">
      {/* far legs, behind the body */}
      {leg(1)}
      {leg(3)}
      <g ref={ref("torso")} transform={`translate(0 ${r.hipY})`}>
        {/* tail, pointing down */}
        <path d="M-23 -9C-27 -8 -28.5 -4 -27.5 -1C-25.5 -3 -24.5 -6 -22 -8Z" fill={INK} />
        {/* torso: rounded haunch at the back, deep chest at the front */}
        <path
          d={
            variant === "stag"
              ? "M-25 -9C-21 -16 -8 -15.5 2 -14.5C10 -14.5 17 -16 21 -12.5C26.5 -9 26.5 -1 22 3.5C18 5.5 12 3.5 8 2.5C0 1.5 -8 2.5 -14 3.5C-21 4.5 -26.5 0 -25 -9Z"
              : "M-24 -8C-20 -14 -8 -13.5 2 -12.5C10 -12.5 16 -13.5 20 -10.5C24.5 -7.5 24.5 -1 21 2.5C17 4.5 12 2.5 8 1.5C0 0.5 -8 1.5 -14 2.5C-20 3.5 -25.5 0 -24 -8Z"
          }
          fill={INK}
        />
        {/* neck at ~45° forward, pivoting at the withers: down to graze, up to look */}
        <g ref={ref("neck")}>
          <path d={`M${13 - 2 * nw} -5L${21 + 2 * nw} -10L${30 + nw} -25L${24 - nw} -28Z`} fill={INK} />
          <g ref={ref("head")}>
            {/* head with a tapered snout */}
            <path
              d={`M22.5 -29C25.5 -33 30.5 -32 32.5 -29.5L${r.snout} -25.5C${r.snout + 1} -24.5 ${r.snout} -22.5 ${r.snout - 2} -22.5L31.5 -23C27.5 -23 23.5 -25 22.5 -28Z`}
              fill={INK}
            />
            {/* leaf-shaped ear, angled back (bigger on the doe and fawn) */}
            <path d="M25 -30C22.5 -34.5 19 -37.5 15.5 -38.5C17.5 -34.5 20.5 -31.5 23 -29Z" fill={INK} transform={`translate(24 -29.5) scale(${r.ear}) translate(-24 29.5)`} />
            {r.antlers && (
              <path
                d="M27 -31C25 -39 20 -45 12 -48M21.5 -40C21.5 -45 23.5 -48.5 26 -51M16.5 -45C15.5 -49.5 16.5 -53 19 -55.5M29 -31C28.5 -40 24.5 -47 18 -51M25 -43C26 -47.5 28.5 -50.5 31 -52.5"
                fill="none"
                stroke={INK}
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            )}
          </g>
        </g>
      </g>
      {/* near legs, in front of the body */}
      {leg(0)}
      {leg(2)}
    </svg>
  );
}

type Parts = Record<string, SVGElement | null>;

/** Pose one deer: legs from the stride phase (blended toward standing by `rest`), body bob/pitch, neck and head tilt. */
function pose(p: Parts, v: DeerVariant, phase: number, gaitName: GaitName, rest: number, neckDeg: number, headDeg: number) {
  const r = RIGS[v];
  const g = GAIT[gaitName];
  const moving = 1 - rest;
  // A small double bob while walking; a bounding lift and rocking pitch while galloping.
  const bob =
    gaitName === "walking"
      ? -0.7 * Math.abs(Math.sin(2 * Math.PI * phase * 2)) * moving
      : -2.8 * Math.max(0, Math.sin(2 * Math.PI * phase)) * moving;
  const pitch = gaitName === "galloping" ? 6 * Math.sin(2 * Math.PI * phase + 0.6) * moving : 0;
  const rad = (pitch * Math.PI) / 180;
  p.torso?.setAttribute("transform", `translate(0 ${(r.hipY + bob).toFixed(2)}) rotate(${pitch.toFixed(2)})`);
  p.neck?.setAttribute("transform", `rotate(${neckDeg.toFixed(2)} 17 -9)`);
  p.head?.setAttribute("transform", `rotate(${headDeg.toFixed(2)} 25 -27)`);
  const hips: [number, 1 | -1][] = [
    [r.hind, -1], // near hind: hock points back
    [r.hind + 3, -1], // far hind
    [r.front, 1], // near front: knee points forward
    [r.front + 3, 1], // far front
  ];
  hips.forEach(([hx0, bend], i) => {
    const hx = hx0 * Math.cos(rad);
    const hy = r.hipY + bob + hx0 * Math.sin(rad);
    const [gx, gy] = footAt(phase + g.offsets[i], g);
    const fx = hx0 + gx * moving; // standing: foot straight under the hip
    const fy = -1 + gy * moving;
    const [kx, ky] = knee(hx, hy, fx, fy, r.U, r.L, bend);
    const u = p[`u${i}`];
    const l = p[`l${i}`];
    u?.setAttribute("x1", hx.toFixed(2));
    u?.setAttribute("y1", hy.toFixed(2));
    u?.setAttribute("x2", kx.toFixed(2));
    u?.setAttribute("y2", ky.toFixed(2));
    l?.setAttribute("x1", kx.toFixed(2));
    l?.setAttribute("y1", ky.toFixed(2));
    l?.setAttribute("x2", fx.toFixed(2));
    l?.setAttribute("y2", fy.toFixed(2));
  });
}

// ---- Crossing simulation -----------------------------------------------------

type Deer = {
  key: string;
  variant: DeerVariant;
  role: "solo" | "lead" | "follow";
  leader: string | null; // the deer this one follows (the one just ahead of it)
  grazeFor: number | null; // how long it grazes at stopAt, when set
  dir: 1 | -1;
  x: number; // px, center
  delay: number; // seconds before it sets off
  state: State;
  until: number; // seconds left in a timed state
  phase: number;
  gait: GaitName;
  rest: number; // 0 moving pose … 1 standing pose
  neck: number;
  head: number;
  stopAt: number | null; // px where it stops (graze / look), once
  burst: number; // seconds left in a playful gallop
  done: boolean;
};

const between = (a: number, b: number) => a + Math.random() * (b - a);
const WALK = 36; // px/s at scale 1
const GALLOP = 130;

function speedOf(d: Deer, s: State) {
  const k = RIGS[d.variant].scale;
  if (s === "galloping") return GALLOP * k;
  if (s === "walking") return WALK * k * (d.variant === "fawn" ? 1.25 : 1); // the fawn's quicker walk
  return 0;
}

type Kind = "A" | "B" | "C" | "D";

function makeCrossing(kind: Kind, vw: number): Deer[] {
  const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
  const start = dir > 0 ? -60 : vw + 60;
  const at = (f: number) => (dir > 0 ? vw * f : vw * (1 - f));
  const base = (variant: DeerVariant, role: Deer["role"], delay: number, stopAt: number | null): Deer => ({
    key: `${variant}-${Math.random().toString(36).slice(2, 8)}`,
    variant, role, dir, x: start, delay, state: "walking", until: 0, phase: Math.random(), gait: "walking",
    rest: 0, neck: 0, head: 0, stopAt, burst: 0, done: false, leader: null, grazeFor: null,
  });
  if (kind === "A") return [base("stag", "solo", 0, Math.random() < 0.7 ? at(between(0.3, 0.65)) : null)];
  if (kind === "B") {
    const doe = base("doe", "lead", 0, at(between(0.44, 0.56)));
    const fawn = base("fawn", "follow", between(2.2, 3), null);
    fawn.leader = doe.key;
    return [doe, fawn];
  }
  if (kind === "D") {
    // A herd of 5 to 7 in single file: a stag or doe leads, the rest are mostly does
    // with a fawn or two. The leader grazes longer in the clearing and everyone
    // behind it stops to graze too; stragglers gallop to catch up afterwards.
    const lead = base(Math.random() < 0.5 ? "stag" : "doe", "lead", 0, at(between(0.5, 0.62)));
    lead.grazeFor = between(9, 13);
    const herd = [lead];
    const size = 5 + Math.floor(Math.random() * 3);
    const fawns = 1 + Math.floor(Math.random() * 2);
    const rest: DeerVariant[] = Array.from({ length: size - 1 }, (_, i) => (i < fawns ? "fawn" : "doe"));
    rest.sort(() => Math.random() - 0.5);
    let delay = 0;
    for (const variant of rest) {
      delay += between(1.4, 2.4);
      const d = base(variant, "follow", delay, null);
      d.leader = herd[herd.length - 1].key;
      herd.push(d);
    }
    return herd;
  }
  return Math.random() < 0.5
    ? [base("doe", "solo", 0, at(between(0.42, 0.58)))]
    : [base("fawn", "solo", 0, Math.random() < 0.5 ? at(between(0.4, 0.6)) : null)];
}

const approach = (cur: number, target: number, rate: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

function step(d: Deer, dt: number, vw: number, lead: Deer | undefined) {
  // Spacing behind the deer ahead grows with body size (61px for a fawn, 80px for a stag).
  const near = 30 + 50 * Math.max(RIGS[d.variant].scale, lead ? RIGS[lead.variant].scale : 0);
  if (d.done) return;
  if (d.delay > 0) {
    d.delay -= dt;
    return;
  }
  const ahead = (px: number) => (px - d.x) * d.dir; // > 0 while px is still in front

  // Decide what to do.
  if (d.role === "follow" && lead) {
    const gap = lead.done ? Infinity : ahead(lead.x);
    const leadStopped = lead.state === "grazing" || lead.state === "alert";
    if (leadStopped && gap > 0 && gap < near) {
      // Waiting beside mum: nibble, look around, nibble…
      if (d.state !== "grazing" && d.state !== "alert") {
        d.state = Math.random() < 0.6 ? "grazing" : "alert";
        d.until = between(1.6, 3);
      } else if ((d.until -= dt) <= 0) {
        d.state = d.state === "grazing" ? "alert" : "grazing";
        d.until = between(1.6, 3);
      }
    } else if (gap > near * 1.9 || d.burst > 0) {
      d.state = "galloping"; // bound to catch up
      d.burst = Math.max(0, d.burst - dt);
      if (gap < near * 0.7) d.burst = 0;
    } else {
      d.state = "walking";
      if (gap > near * 0.85 && Math.random() < (d.variant === "fawn" ? 0.25 : 0.06) * dt) d.burst = between(0.5, 0.9); // a playful hop now and then
    }
  } else if (d.state === "grazing" || d.state === "alert") {
    if ((d.until -= dt) <= 0) d.state = "walking";
  } else if (d.stopAt !== null && ahead(d.stopAt) <= 0) {
    d.state = d.grazeFor ? "grazing" : d.variant === "stag" ? "alert" : "grazing";
    d.until = d.grazeFor ?? (d.variant === "stag" ? between(1.5, 2.5) : d.variant === "doe" ? between(5, 8) : between(2.5, 3.5));
    d.stopAt = null;
  } else if (d.variant === "fawn") {
    if (d.burst > 0) d.burst -= dt;
    else if (Math.random() < 0.15 * dt) d.burst = between(0.6, 1);
    d.state = d.burst > 0 ? "galloping" : "walking";
  } else {
    d.state = "walking";
  }

  // Move, and advance the legs by exactly the distance covered.
  const k = RIGS[d.variant].scale;
  let v = speedOf(d, d.state);
  // Tucked in right behind mum: match her pace instead of bumping into her.
  if (d.role === "follow" && lead && !lead.done && d.state === "walking" && ahead(lead.x) < near * 0.5) v = Math.min(v, speedOf(lead, lead.state));
  const dx = v * dt;
  d.x += dx * d.dir;
  if (d.state === "walking" || d.state === "galloping") d.gait = d.state;
  d.phase += dx / k / GAIT[d.gait].stride;
  d.rest = approach(d.rest, v > 0 ? 0 : 1, 9, dt);
  d.neck = approach(d.neck, d.state === "grazing" ? 92 : d.state === "alert" ? -14 : d.state === "galloping" ? -8 : 0, 3.2, dt);
  d.head = approach(d.head, d.state === "grazing" ? 28 : 0, 3.2, dt);
  if ((d.dir > 0 && d.x > vw + 70) || (d.dir < 0 && d.x < -70)) d.done = true;
}

type Shown = { key: string; variant: DeerVariant; x: number };

export default function DeerParade() {
  const [shown, setShown] = useState<Shown[] | null>(null);
  const [still, setStill] = useState(false);
  const sim = useRef<Deer[]>([]);
  const parts = useRef<Record<string, Parts>>({});
  const wraps = useRef<Record<string, HTMLDivElement | null>>({});
  const cycle = useRef(0);
  const timer = useRef(0);

  const spawn = useCallback(() => {
    const n = cycle.current++;
    // A and B take turns; now and then a solo doe or fawn (C) or a herd (D) takes a turn instead.
    const r = Math.random();
    const kind: Kind = n === 0 ? "A" : r < 0.2 ? "C" : r < 0.4 ? "D" : n % 2 === 0 ? "A" : "B";
    sim.current = makeCrossing(kind, window.innerWidth);
    setShown(sim.current.map((d) => ({ key: d.key, variant: d.variant, x: d.x })));
  }, []);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const t = window.setTimeout(() => setStill(true), 0);
      return () => window.clearTimeout(t);
    }
    timer.current = window.setTimeout(spawn, 5000);
    return () => window.clearTimeout(timer.current);
  }, [spawn]);

  // The animation loop for the current crossing.
  useEffect(() => {
    if (!shown) return;
    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const vw = window.innerWidth;
      const deer = sim.current;
      for (const d of deer) {
        step(d, dt, vw, d.leader ? deer.find((o) => o.key === d.leader) : undefined);
        const k = RIGS[d.variant].scale;
        const w = wraps.current[d.key];
        if (w) w.style.transform = `translate(${(d.x - 45).toFixed(1)}px, 0) scale(${d.dir * k}, ${k})`;
        pose(parts.current[d.key] ?? {}, d.variant, d.phase, d.gait, d.rest, d.neck, d.head);
      }
      if (deer.every((d) => d.done)) {
        setShown(null);
        timer.current = window.setTimeout(spawn, between(35000, 45000));
        return;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [shown, spawn]);

  const bindFor = (key: string) => (part: string, el: SVGElement | null) => {
    (parts.current[key] ??= {})[part] = el;
  };

  if (still) {
    // Reduced motion: one doe standing quietly by the left-hand trees.
    return (
      <div className="absolute bottom-1 left-[340px] hidden origin-bottom scale-90 sm:block">
        <DeerSilhouette
          variant="doe"
          bind={(part, el) => {
            const p = (parts.current.still ??= {});
            p[part] = el;
            if (part === "l2" && el) pose(p, "doe", 0, "walking", 1, 0, 0);
          }}
        />
      </div>
    );
  }
  if (!shown) return null;
  return (
    <div className="absolute inset-x-0 bottom-1 hidden h-[97px] sm:block">
      {shown.map((d) => (
        <div
          key={d.key}
          ref={(el) => {
            wraps.current[d.key] = el;
          }}
          className="absolute bottom-0 left-0"
          style={{ transformOrigin: "45px 100%", transform: `translate(${d.x - 45}px, 0)` }}
        >
          <DeerSilhouette variant={d.variant} bind={bindFor(d.key)} />
        </div>
      ))}
    </div>
  );
}
