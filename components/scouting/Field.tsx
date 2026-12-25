"use client";
// The field, drawn from above with the blue wall on the left. Everything is stored that way up; `flip` only
// turns the picture for people sitting on the other side of the stands.
import { useRef, type PointerEvent, type ReactNode } from "react";
import type { Pack, Pt } from "@/lib/scouting";

export const RED = "#b91c1c", BLUE = "#1d4ed8", INK = "#6b1e2a";
export const turned = (flip: boolean, [x, y]: Pt): Pt => (flip ? [1000 - x, 500 - y] : [x, y]);

export function Field({ field, flip = false, label, children, onDown, onMove, onUp }: {
  field: Pack["field"]; flip?: boolean; label: string; children?: ReactNode;
  onDown?: (p: Pt) => void; onMove?: (p: Pt) => void; onUp?: (p: Pt) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const finger = useRef<number | null>(null);
  const at = (e: PointerEvent): Pt => {
    const r = svg.current!.getBoundingClientRect();
    const c = (v: number, max: number) => Math.round(Math.min(max, Math.max(0, v)));
    return turned(flip, [c(((e.clientX - r.left) / r.width) * 1000, 1000), c(((e.clientY - r.top) / r.height) * 500, 500)]);
  };
  const live = !!onDown;
  return (
    <svg ref={svg} viewBox="0 0 1000 500" role="img" aria-label={label} className={`block w-full select-none rounded-xl ${live ? "touch-none cursor-crosshair" : ""}`}
      onPointerDown={live ? (e) => { if (finger.current !== null) return; finger.current = e.pointerId; svg.current!.setPointerCapture(e.pointerId); onDown(at(e)); } : undefined}
      onPointerMove={live ? (e) => { if (e.pointerId === finger.current) onMove?.(at(e)); } : undefined}
      onPointerUp={live ? (e) => { if (e.pointerId === finger.current) { finger.current = null; onUp?.(at(e)); } } : undefined}
      onPointerCancel={live ? (e) => { if (e.pointerId === finger.current) { finger.current = null; onUp?.(at(e)); } } : undefined}>
      <rect width="1000" height="500" fill="#d9d5cc" />
      {field.image
        ? <image href={field.image} width="1000" height="500" preserveAspectRatio="none" transform={flip ? "rotate(180 500 250)" : undefined} />
        : <Sketch kind={field.drawing} flip={flip} />}
      <rect x="1.5" y="1.5" width="997" height="497" rx="10" fill="none" stroke="#5f574d" strokeWidth="3" />
      {children}
    </svg>
  );
}

function Sketch({ kind, flip }: { kind: Pack["field"]["drawing"]; flip: boolean }) {
  const box = (x: number, y: number, w: number, h: number, c: string, text: string, size: number) => {
    const [X, Y] = flip ? [1000 - x - w, 500 - y - h] : [x, y];
    return (
      <g key={text + c}>
        <rect x={X} y={Y} width={w} height={h} rx="7" fill="#fffdf8" stroke={c} strokeWidth="4" />
        <text x={X + w / 2} y={Y + h / 2 + size * 0.35} fontSize={size} fontWeight="700" fill={c} textAnchor="middle">{text}</text>
      </g>
    );
  };
  const [left, right] = flip ? [RED, BLUE] : [BLUE, RED];
  return (
    <g>
      <rect width="250" height="500" fill={left} opacity=".1" /><rect x="750" width="250" height="500" fill={right} opacity=".1" />
      <path d="M500 0V500" stroke="#8c8478" strokeWidth="3" strokeDasharray="10 8" />
      <path d="M250 0V500" stroke={left} strokeWidth="3" /><path d="M750 0V500" stroke={right} strokeWidth="3" />
      {kind === "rebuilt" && (
        <>
          <path d="M230 83V199M270 83V199M230 301V417M270 301V417" stroke={left} strokeWidth="3" opacity=".5" />
          <path d="M730 83V199M770 83V199M730 301V417M770 301V417" stroke={right} strokeWidth="3" opacity=".5" />
          <g fill="#c9a24b" opacity=".75">{Array.from({ length: 40 }, (_, i) => <circle key={i} cx={467 + (i % 5) * 16.5} cy={188 + Math.floor(i / 5) * 17.7} r="5.5" />)}</g>
          {box(207, 207, 86, 86, BLUE, "HUB", 20)}{box(707, 207, 86, 86, RED, "HUB", 20)}
          {box(2, 190, 64, 74, BLUE, "TOWER", 14)}{box(934, 236, 64, 74, RED, "TOWER", 14)}
        </>
      )}
    </g>
  );
}

export function Robot({ at, flip = false, color, text, ghost }: { at: Pt; flip?: boolean; color: string; text: string; ghost?: boolean }) {
  const [x, y] = turned(flip, at);
  return (
    <g opacity={ghost ? 0.4 : 1} pointerEvents="none">
      <rect x={x - 34} y={y - 25} width="68" height="50" rx="8" fill={ghost ? "none" : color} stroke={ghost ? color : "#fff"} strokeWidth="3" strokeDasharray={ghost ? "7 5" : undefined} />
      <text x={x} y={y + 6.5} fill={ghost ? color : "#fff"} fontSize="18" fontWeight="700" textAnchor="middle">{text}</text>
    </g>
  );
}

/** A drawn auto: the line from the starting spot, and numbered stops. */
export function PathLine({ start, p, s, flip = false, color = INK }: { start?: Pt | null; p: number[]; s: [number, number, string][]; flip?: boolean; color?: string }) {
  const pts: Pt[] = start ? [turned(flip, start)] : [];
  for (let i = 0; i + 1 < p.length; i += 2) pts.push(turned(flip, [p[i]!, p[i + 1]!]));
  const [a, b] = pts.slice(-2);
  const turn = a && b ? (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI : 0;
  return (
    <g pointerEvents="none">
      {pts.length > 1 && <polyline points={pts.map((q) => q.join(",")).join(" ")} fill="none" stroke={color} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />}
      {b && <path d="M-13 -13L11 0L-13 13Z" fill={color} transform={`translate(${b[0]} ${b[1]}) rotate(${turn})`} />}
      {s.map(([x, y], i) => {
        const [X, Y] = turned(flip, [x, y]);
        return (
          <g key={i}>
            <circle cx={X} cy={Y} r="19" fill={color} stroke="#fff" strokeWidth="4" />
            <text x={X} y={Y + 7} fill="#fff" fontSize="20" fontWeight="700" textAnchor="middle">{i + 1}</text>
          </g>
        );
      })}
    </g>
  );
}
