"use client";
// The big time on countdowns and timers: laid out, sized and placed the way the widget's settings say.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { aloud, autoUnits, BRIEF, FONTS, oneLine, partsTo, type FullLook, type Part, type Unit } from "@/lib/countdown";
import { dim } from "./parts";

/** Loads a font the first time something uses it. */
export function useFont(key: string) {
  useEffect(() => {
    const web = FONTS[key]?.web, id = `dash-font-${key}`;
    if (!web || document.getElementById(id)) return;
    const l = document.createElement("link");
    l.id = id; l.rel = "stylesheet"; l.href = `https://fonts.googleapis.com/css2?family=${web}&display=swap`;
    document.head.append(l);
  }, [key]);
}

/** Digits in boxes of one width, so the line doesn't shake as the seconds go by. */
function Digits({ text, steady }: { text: string; steady: boolean }) {
  if (steady) return <span className="tabular-nums">{text}</span>;
  return <span className="whitespace-nowrap">{[...text].map((c, i) => (/\d/.test(c) ? <span key={i} className="inline-block w-[1.12ch] text-center">{c}</span> : <span key={i} className="whitespace-pre">{c}</span>))}</span>;
}

const NARROW = 34, FLOOR = 1;
/**
 * `parts`: the numbers, or `words` in their place ("It's time!"). `at` gives the numbers for a countdown, which may drop
 * its smallest units where they don't fit. `flow`: inside a list of blocks, where only the width is a limit.
 */
export default function Big({ look, name, parts, at, now, allDay = false, words, note, flow, alert }: {
  look: FullLook; name: string | null; parts?: Part[]; at?: number; now?: number; allDay?: boolean; words?: string; note?: string | null; flow?: boolean; alert?: boolean;
}) {
  const outer = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null);
  const [{ px, em }, setFit] = useState({ px: 0, em: 0 });
  useFont(look.font);
  // A name and a time that would be tiny side by side go on two lines instead, such as on a phone.
  const place = (look.name === "left" || look.name === "right") && em > 0 && em < NARROW ? "top" : look.name, side = place === "left" || place === "right";
  const units: Unit[] = look.units ?? autoUnits((at ?? 0) - (now ?? 0), allDay, em < 13 ? 2 : em < 20 ? 3 : 4);
  const list = parts ?? (at !== undefined && now !== undefined ? partsTo(at, now, units, look.style === "clock") : []), say = words ?? (list.length ? null : "Today");
  // Whole words need room: in a tight spot it says min, not Minutes.
  const tight = em > 0 && em / Math.max(1, list.length) < (look.style === "beside" ? 6 : 4.2) && list.length > 1, word = (p: Part) => (tight && p.u !== "d" ? BRIEF[p.u] : p.word);
  const shown = name && place !== "none" ? name : null, apart = side && look.apart && !!shown;

  const fit = useRef(() => {});
  // Measured again only when something that changes its shape does, not on every tick.
  const shape = JSON.stringify([look, shown, say, list.map((p) => [p.u, p.n.length, p.word]), note, place, tight, flow]);
  useLayoutEffect(() => {
    fit.current = () => {
      const o = outer.current, i = inner.current;
      if (!o || !i || !o.clientWidth) return;
      const base = parseFloat(getComputedStyle(o).fontSize) || 14, kids = [...i.children] as HTMLElement[], W = o.clientWidth - 1, H = flow ? Infinity : o.clientHeight - 1;
      const fits = (px: number) => {
        i.style.fontSize = `${px}px`;
        const gap = parseFloat(getComputedStyle(i).columnGap) || 0, w = kids.map((k) => k.offsetWidth), h = kids.map((k) => k.offsetHeight), sum = (n: number[]) => n.reduce((a, b) => a + b, 0) + gap * (n.length - 1);
        return side ? sum(w) <= W && Math.max(...h) <= H : Math.max(...w) <= W && sum(h) <= H;
      };
      // The biggest size that fits, found by halving. Small print has a smallest size, so it can't be worked out in one go.
      let lo = FLOOR, hi = Math.max(FLOOR, !look.fill ? base : flow ? base * 3 : o.clientHeight);
      if (fits(hi)) lo = hi; else for (let n = 0; n < 12; n++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
      i.style.fontSize = `${lo}px`;
      const em = Math.round(o.clientWidth / base);
      setFit((p) => (p.px === lo && p.em === em ? p : { px: lo, em }));
    };
    fit.current();
  }, [shape]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const go = () => fit.current(), r = new ResizeObserver(go);
    if (outer.current) r.observe(outer.current);
    document.fonts?.addEventListener("loadingdone", go);
    return () => { r.disconnect(); document.fonts?.removeEventListener("loadingdone", go); };
  }, []);

  const font = FONTS[look.font], steady = !!font.steady, col = look.pos % 3, row = Math.floor(look.pos / 3), JUSTIFY = ["flex-start", "center", "flex-end"], TEXT = ["left", "center", "right"] as const;
  // Side by side, each one lines up with its own edge.
  const align = (first: boolean) => (apart ? (first ? "left" : "right") : TEXT[col]);
  let time: ReactNode;
  if (say) time = <span className="whitespace-nowrap">{say}</span>;
  else if (look.style === "short" || look.style === "clock") time = <span className="whitespace-nowrap"><Digits text={oneLine(list, look.style === "clock")} steady={steady} /></span>;
  else time = (
    <span className={`inline-flex whitespace-nowrap ${look.style === "under" ? "gap-x-[0.5em]" : "items-baseline gap-x-[0.4em]"}`}>
      {list.map((p) => look.style === "under"
        ? <span key={p.u} className="flex min-w-[1.3em] flex-col items-center"><Digits text={p.n} steady={steady} /><span className="mt-[0.35em] text-[max(8px,0.34em)] font-medium leading-none">{word(p)}</span></span>
        : <span key={p.u}><Digits text={p.n} steady={steady} /><span className="ml-[0.25em] text-[max(8px,0.5em)]">{word(p).toLowerCase()}</span></span>)}
    </span>
  );
  const label = shown && <div key="name" className="w-max max-w-[22ch] text-balance leading-[1.1] [overflow-wrap:anywhere]" style={{ fontSize: `${look.ns}em`, textAlign: align(place === "left") }}>{shown}</div>;
  const clock = (
    <div key="time" className="w-max" style={{ textAlign: align(place === "right") }}>
      <div role="timer" aria-label={say ?? aloud(list)} className={`leading-none ${alert ? "text-[color:var(--p-error-text)]" : ""}`} style={{ fontSize: `${look.ts}em` }}><span aria-hidden>{time}</span></div>
      {note && look.date && <div className={`mt-[0.5em] whitespace-nowrap font-normal not-italic leading-tight ${dim}`} style={{ fontSize: `max(10px, ${look.ts * 0.24}em)`, fontFamily: "var(--font-body)" }}>{note}</div>}
    </div>
  );
  return (
    <div className={flow ? "w-full" : "relative h-full min-h-0 w-full"} style={flow ? { paddingInline: `${look.px}%` } : undefined}>
    <div ref={outer} className={`flex overflow-hidden ${flow ? "w-full" : "absolute"}`} style={{ inset: flow ? undefined : `${look.py}% ${look.px}%`, alignItems: JUSTIFY[row], justifyContent: JUSTIFY[col] }}>
      <div ref={inner} className={`flex shrink-0 ${side ? "items-center" : "flex-col gap-[0.6em]"} ${apart ? "w-full justify-between" : "w-max"}`}
        style={{ gap: side ? `${look.gap}em` : undefined, fontSize: px || undefined, visibility: px ? undefined : "hidden", fontFamily: font.css, fontWeight: look.light ? 500 : 800, fontStyle: look.italic ? "italic" : undefined, color: look.color === "accent" ? "var(--p-accent)" : "var(--p-text)", alignItems: side ? undefined : JUSTIFY[col] }}>
        {place === "left" || place === "top" ? [label, clock] : [clock, label]}
      </div>
    </div>
    </div>
  );
}
