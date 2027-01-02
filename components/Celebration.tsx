"use client";
// The full-screen "You're checked in" / "You're checked out". Green with confetti on the way in, maroon on the
// way out, gone after 3 seconds or a tap. Three looks: fun (the platypus waves from a porthole), medium (the icon in a
// brass ring, with ripples and a few gold sparks) and minimal (just the icon).
// With reduced motion, the site's own rule stops every CSS animation and only the fade below is left.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { clock } from "@/lib/attendance";
import { setHost, type Moment } from "@/lib/celebrate";

const STAY = 3000;
/** How long each one stays when more people are waiting for theirs. */
const STAY_BUSY = 1600;
const MASCOT = "/platypus_9181.svg";

interface Shown extends Moment { key: number; style: "fun" | "medium" | "minimal"; left: number }

const nameList = (n: string[]) =>
  n.length > 4 ? `${n.slice(0, 3).join(", ")} and ${n.length - 3} more` : n.length > 1 ? `${n.slice(0, -1).join(", ")} and ${n.at(-1)}` : n[0] ?? "";

const leftOf = (r?: React.RefObject<HTMLElement | null>) => r?.current?.getBoundingClientRect().left ?? 0;

/** Put one on any page with check-in buttons. `beside`: leave everything to the left of this element in view (the kiosk's QR code). */
export default function CelebrationHost({ name, beside, preload }: { name?: string; beside?: React.RefObject<HTMLElement | null>; preload?: boolean }) {
  const [shown, setShown] = useState<Shown | null>(null);
  const waiting = useRef<Omit<Shown, "key" | "left">[]>([]);
  const since = useRef(0);
  const count = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const next = useCallback(() => {
    const w = waiting.current;
    if (!w.length) { since.current = 0; setShown(null); return; }
    // People who came in (or left) together share one screen.
    const other = w.findIndex((m) => m.what !== w[0].what);
    const group = w.splice(0, other < 0 ? w.length : other);
    const last = group[group.length - 1];
    const edge = leftOf(beside);
    since.current = Date.now();
    setShown({
      ...last, key: ++count.current, names: [...new Set(group.flatMap((m) => m.names))], note: group.length > 1 ? undefined : last.note,
      // On an upright kiosk the QR code is above the list, not beside it, and the screen covers everything.
      left: edge > 200 ? edge - 16 : 0,
    });
  }, [beside]);
  useEffect(() => {
    if (!shown) return;
    timer.current = setTimeout(next, waiting.current.length ? STAY_BUSY : STAY);
    return () => clearTimeout(timer.current);
  }, [shown, next]);

  useEffect(() => {
    const off = setHost((list, style) => {
      waiting.current.push(...list.map((m) => ({ ...m, names: m.names.length ? m.names : name ? [name.split(" ")[0]] : [], style })));
      if (!since.current) { next(); return; }
      clearTimeout(timer.current);
      timer.current = setTimeout(next, Math.max(0, since.current + STAY_BUSY - Date.now()));
    });
    return () => { off(); waiting.current = []; since.current = 0; setShown(null); };
  }, [name, next]);
  // The kiosk stays open all day, so its first check-in shouldn't wait for the picture.
  useEffect(() => { if (preload) new Image().src = MASCOT; }, [preload]);

  return shown && createPortal(<Celebration key={shown.key} m={shown} onClose={next} />, document.body);
}

function Celebration({ m, onClose }: { m: Shown; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  // From script, because the site switches CSS animations off for reduced motion and a fade is still wanted there.
  useLayoutEffect(() => { box.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: "ease-out" }); }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  const inn = m.what === "in";
  const who = nameList(m.names);
  const several = m.names.length > 1;
  return (
    <div ref={box} className={`cheer cheer-${m.what}`} style={{ left: m.left }} onClick={(e) => { e.stopPropagation(); onClose(); }}>
      {m.style === "fun" && inn && <Confetti />}
      <div className="cheer-body">
        {m.style === "fun" ? <Porthole inn={inn} /> : m.style === "medium" ? <Ring inn={inn} /> : <span className="cheer-icon"><Icon inn={inn} /></span>}
        <div role="status">
          <p className="cheer-state">{several ? "Checked" : m.auto ? "You’re auto checked" : "You’re checked"} {m.what}!</p>
          <p className="cheer-name">{inn ? "Welcome aboard" : "See you next time"}{who && `, ${who}`}!</p>
          <p className="cheer-note">{[clock(m.at), m.note].filter(Boolean).join(" · ")}</p>
        </div>
      </div>
      {m.style !== "minimal" && <Sea />}
      <button type="button" className="cheer-close">Tap to close</button>
    </div>
  );
}

/** A check mark on the way in, an arrow out of a door on the way out. */
function Icon({ inn }: { inn: boolean }) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden>
      <circle cx="50" cy="50" r="46" className="cheer-disc" />
      {inn ? <path d="M28 52 L44 68 L73 35" pathLength={1} className="cheer-draw" />
        : <><path d="M52 28 H30 V72 H52" pathLength={1} className="cheer-draw" /><path d="M44 50 H74 M62 37 L75 50 L62 63" pathLength={1} className="cheer-draw cheer-draw2" /></>}
    </svg>
  );
}

/** The team mascot behind the water, with an arm drawn to match, in a brass porthole. */
function Porthole({ inn }: { inn: boolean }) {
  return (
    <div className="cheer-port" aria-hidden>
      <svg viewBox="0 0 400 400">
        <defs><clipPath id="cheer-clip"><circle cx="200" cy="200" r="168" /></clipPath></defs>
        <g clipPath="url(#cheer-clip)">
          <rect width="400" height="400" fill={inn ? "#bfe3f5" : "#f6c58f"} />
          <circle cx={inn ? 320 : 300} cy={inn ? 92 : 232} r={inn ? 30 : 56} fill={inn ? "#ffe08a" : "#f08a4b"} />
          <g className="cheer-pop">
            <g className="cheer-arm">
              <path d="M128 300 C104 272 84 236 76 196" fill="none" stroke="#3F1A03" strokeWidth="50" strokeLinecap="round" />
              <path d="M128 300 C104 272 84 236 76 196" fill="none" stroke="#9F734D" strokeWidth="40" strokeLinecap="round" />
              <path d="M52 190 C40 168 42 146 54 144 C62 143 65 150 66 156 C64 138 70 124 80 125 C90 126 90 142 88 154 C92 142 102 136 109 142 C118 152 110 176 100 190 C88 202 62 204 52 190 Z" fill="#5B4D3E" stroke="#3F1A03" strokeWidth="5" strokeLinejoin="round" />
              <path d="M67 158 L69 170 M88 156 L85 169" fill="none" stroke="#3F1A03" strokeWidth="4" strokeLinecap="round" />
            </g>
            <image href={MASCOT} x="2" y="92" width="353" height="311" />
          </g>
          <path className="cheer-swell" d="M-80 292 q20 -16 40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 V400 H-80 Z" fill={inn ? "#2b7fa8" : "#7a3b4a"} />
          <path className="cheer-swell cheer-swell2" d="M-80 318 q20 -14 40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 V400 H-80 Z" fill={inn ? "#1d6387" : "#5c2636"} />
        </g>
        <circle cx="200" cy="200" r="180" fill="none" stroke="#7d5f1f" strokeWidth="32" />
        <circle cx="200" cy="200" r="180" fill="none" stroke="#d9b45c" strokeWidth="25" />
        {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => <circle key={a} cx="200" cy="20" r="6" fill="#7d5f1f" transform={`rotate(${a + 22.5} 200 200)`} />)}
      </svg>
      <span className="cheer-badge"><Icon inn={inn} /></span>
    </div>
  );
}

const SPARKS = Array.from({ length: 12 }, (_, i) => i * 30 + 15);
/** Medium: the icon in the porthole's brass, two ripples and a short ring of sparks. */
function Ring({ inn }: { inn: boolean }) {
  return (
    <div className="cheer-ring" aria-hidden>
      <i className="cheer-ripple" /><i className="cheer-ripple cheer-ripple2" />
      <svg className="cheer-sparks" viewBox="-100 -100 200 200">
        {SPARKS.map((a, i) => <g key={a} transform={`rotate(${a})`}><path d={`M0 -66 V${i % 2 ? -73 : -79}`} className="cheer-spark" /></g>)}
      </svg>
      <span className="cheer-icon"><Icon inn={inn} /></span>
    </div>
  );
}

function Sea() {
  const wave = "M0 30 q50 -30 100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 V90 H0 Z";
  return (
    <svg className="cheer-sea" viewBox="0 0 1000 90" preserveAspectRatio="none" aria-hidden>
      <path d={wave} /><path d={wave} transform="translate(-50 18)" />
    </svg>
  );
}

const COLORS = ["#f4d27a", "#ffffff", "#c9a24b", "#8fd6a8", "#e2727f", "#7cc4e8"];
/** Spread evenly around a circle with a little unevenness, the same every time. */
const BITS = Array.from({ length: 54 }, (_, i) => {
  const mix = (n: number) => (Math.sin(i * n) * 43758.5453) % 1;
  const a = (i / 54) * Math.PI * 2, far = 26 + Math.abs(mix(12.99)) * 30;
  return {
    "--x": `${Math.round(Math.cos(a) * far * 1.15)}cqmax`, "--y": `${Math.round(Math.sin(a) * far * 0.6 - 16)}cqmax`,
    "--r": `${Math.round(mix(78.23) * 900)}deg`, "--d": `${Math.round(Math.abs(mix(37.7)) * 160)}ms`,
    background: COLORS[i % COLORS.length], borderRadius: i % 3 ? "2px" : "50%", aspectRatio: i % 3 ? "0.5" : "1",
  } as React.CSSProperties;
});
function Confetti() {
  return <div className="cheer-bits" aria-hidden>{BITS.map((s, i) => <i key={i} style={s} />)}</div>;
}
