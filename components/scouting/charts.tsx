"use client";
// The graphs' shared pieces: a card, rows with bars, a legend, and the note that follows the pointer.
import { createContext, useContext, useState, type PointerEvent, type FocusEvent, type ReactNode } from "react";
import { OUR_TEAM } from "@/lib/scouting";
import { box } from "@/components/portal/look";

export const quiet = "text-[color:var(--t-muted)]";
export const n1 = (n: number) => String(Math.round(n * 10) / 10);
export const pct = (n: number) => `${Math.round(n * 100)}%`;
const SHORT = 10;

// ---------------------------------------------------------------- the note by the pointer
type Show = (text: string | null, x?: number, y?: number) => void;
const Tip = createContext<Show>(() => {});
export function TipProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<{ text: string; x: number; y: number } | null>(null);
  return (
    <Tip.Provider value={(text, x = 0, y = 0) => setT(text ? { text, x, y } : null)}>
      {children}
      {t && <div aria-hidden className="pointer-events-none fixed z-50 max-w-64 -translate-x-1/2 -translate-y-full rounded-lg bg-[#1c1917] px-3 py-2 text-sm text-[#fffdf8] shadow-xl" style={{ left: Math.min(Math.max(t.x, 132), window.innerWidth - 132), top: Math.max(t.y - 12, 60) }}>{t.text}</div>}
    </Tip.Provider>
  );
}
/** Props that show `text` while the pointer or the keyboard is on something. */
export function useTip() {
  const show = useContext(Tip);
  return (text: string) => ({
    onPointerEnter: (e: PointerEvent) => show(text, e.clientX, e.clientY), onPointerMove: (e: PointerEvent) => show(text, e.clientX, e.clientY), onPointerLeave: () => show(null),
    onFocus: (e: FocusEvent) => { const r = e.currentTarget.getBoundingClientRect(); show(text, r.left + r.width / 2, r.top); }, onBlur: () => show(null),
  });
}

// ---------------------------------------------------------------- pieces
export function Card({ title, sub, legend, children, table }: { title: string; sub?: ReactNode; legend?: [string, string][]; children: ReactNode; /** Heads and rows, for reading the numbers. */ table?: { heads: string[]; rows: (string | number)[][] } }) {
  return (
    <section aria-label={title} className={`${box} flex min-w-0 flex-col p-4`}>
      <h2 className="mb-0 font-display text-lg font-bold leading-tight text-[color:var(--t-title)]">{title}</h2>
      {sub && <p className={`mb-0 mt-0.5 text-sm ${quiet}`}>{sub}</p>}
      {legend && <ul className="mb-0 mt-1 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-sm">{legend.map(([c, l]) => <li key={l} className="flex items-center gap-1.5"><span aria-hidden className="size-3 rounded-[3px]" style={{ background: c }} />{l}</li>)}</ul>}
      <div className="mt-3 min-w-0 flex-1">{children}</div>
      {table && table.rows.length > 0 && (
        <details className="mt-3 text-sm"><summary className={`cursor-pointer ${quiet}`}>See the numbers</summary>
          <div className="mt-2 max-h-72 overflow-auto"><table className="w-full border-collapse text-left tabular-nums"><thead><tr>{table.heads.map((h) => <th key={h} scope="col" className="whitespace-nowrap border-b border-[color:var(--p-border)] py-1 pr-3 font-semibold">{h}</th>)}</tr></thead>
            <tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k} className="whitespace-nowrap border-b border-[color:var(--t-row-line)] py-1 pr-3">{c}</td>)}</tr>)}</tbody></table></div>
        </details>
      )}
    </section>
  );
}
export const Nothing = ({ children }: { children: ReactNode }) => <p className={`mb-0 rounded-lg bg-[color:var(--t-note)] p-3 text-sm ${quiet}`}>{children}</p>;

/** The first ten, our own team, and a button for the rest. */
export function useFew<T extends { team: number }>(list: T[], keep: number[] = [OUR_TEAM]): { rows: T[]; more: ReactNode } {
  const [all, setAll] = useState(false);
  if (list.length <= SHORT + 1) return { rows: list, more: null };
  return { rows: all ? list : list.filter((x, i) => i < SHORT || keep.includes(x.team)), more: <button type="button" onClick={() => setAll(!all)} className="mt-2 text-sm font-semibold text-[color:var(--p-accent)]! underline">{all ? "Show fewer" : `Show all ${list.length} teams`}</button> };
}

/** One team's row: its number, then whatever is drawn for it. Tapping the number picks the team for the other graphs. */
export function TeamRow({ team, picked, onPick, children, end }: { team: number; picked: boolean; onPick: (t: number) => void; children: ReactNode; end?: ReactNode }) {
  return (
    <li className={`flex min-w-0 items-center gap-2 rounded-lg py-1 pl-1.5 pr-2 ${team === OUR_TEAM ? "bg-[color:var(--t-chip)]" : ""}`}>
      <button type="button" aria-pressed={picked} onClick={() => onPick(team)} className={`w-12 shrink-0 text-left text-sm tabular-nums hover:underline ${picked ? "font-bold underline decoration-2 underline-offset-2" : team === OUR_TEAM ? "font-bold" : ""}`}>{team}</button>
      <span className="flex min-w-0 flex-1 items-center">{children}</span>
      {end !== undefined && <span className="shrink-0 whitespace-nowrap text-right text-sm tabular-nums">{end}</span>}
    </li>
  );
}
export const Rows = ({ children }: { children: ReactNode }) => <ul className="m-0 grid list-none gap-0.5 p-0">{children}</ul>;

/** Bars end to end, with a gap between them. `max` is the full width; `track` shows what's left. */
export function Bars({ parts, max, track = false, tip, thin = false }: { parts: [value: number, color: string][]; max: number; track?: boolean; tip: string; thin?: boolean }) {
  const hover = useTip()(tip), shown = parts.filter(([v]) => v > 0);
  return (
    <span {...hover} tabIndex={0} role="img" aria-label={tip} className={`flex w-full gap-[2px] rounded-[4px] ${thin ? "h-[10px]" : "h-[18px]"} ${track ? "bg-[color:var(--c-track)]" : ""}`}>
      {shown.map(([v, c], i) => <span key={i} className={i === shown.length - 1 ? "rounded-r-[4px]" : ""} style={{ width: `${(100 * v) / (max || 1)}%`, background: c }} />)}
    </span>
  );
}
/** Round numbers for an axis from 0. */
export function ticks(max: number, about = 4): number[] {
  const raw = Math.max(max, 1) / about, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map((m) => m * p).find((x) => x >= raw)!;
  return Array.from({ length: Math.ceil(Math.max(max, 1) / step) + 1 }, (_, i) => i * step);
}
