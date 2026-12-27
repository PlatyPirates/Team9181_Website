"use client";
// The graph widget: columns or a line over time, or bars side by side for names. Plain SVG, sized to its box.
// Colors were checked for color blindness on all three themes. The numbers are always one press away, and in the page for screen readers.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { matchName } from "@/lib/scouting";
import { amount, CHARTS, type Cfg, type ChartData } from "@/lib/dashboard";

const COLORS = "[--c1:#257de0] [--c2:#f47230] [[data-portal-theme=dark]_&]:[--c1:#338ced] [[data-portal-theme=dark]_&]:[--c2:#e76624]";
const muted = "var(--p-text-muted)";

const date = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...o });
const short = (d: string, k: ChartData["kind"]) => (k === "match" ? (/^e/.test(d) ? matchName(d).replace(/^(.)\w* /, "$1") : d.toUpperCase()) : k === "month" ? date(d, { month: "short" }) : date(d, { month: "short", day: "numeric" }));
const long = (d: string, k: ChartData["kind"]) => (k === "name" ? d : k === "match" ? matchName(d) : k === "month" ? date(d, { month: "long", year: "numeric" }) : k === "week" ? `Week of ${date(d, { month: "short", day: "numeric" })}` : date(d, { weekday: "short", month: "short", day: "numeric" }));

/** Round numbers for the axis: 0, 5, 10, 15. */
function ticks(max: number, want: number, whole: boolean): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / want, p = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max([1, 2, ...(whole && p <= 1 ? [] : [2.5]), 5, 10].map((m) => m * p).find((s) => s >= raw - 1e-9) ?? raw, whole || max > 3 ? 1 : 0.5);
  return Array.from({ length: Math.ceil(max / step - 1e-9) + 1 }, (_, i) => +(i * step).toFixed(4));
}
const compact = (n: number, money?: boolean) => `${money ? "$" : ""}${n >= 1000 ? `${+(n / 1000).toFixed(1)}k` : n.toLocaleString("en-US", { maximumFractionDigits: 1 })}`;

/** A column with a rounded top that sits flat on the axis. */
const column = (x: number, y: number, w: number, h: number) => {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
};

export default function Chart({ data, cfg, table, name }: { data: ChartData; cfg: Cfg; table: boolean; name: string }) {
  const m = CHARTS[cfg.metric ?? "my_hours"];
  const empty = !data.x.length || data.s.every((s) => s.v.every((v) => !v));
  if (table) return <Table data={data} money={m?.money} />;
  if (empty) return <p className="grid h-full place-items-center px-3 text-center text-[color:var(--p-text-muted)]">Nothing to show for this time yet.</p>;
  return (
    <div className={`flex h-full min-h-0 flex-col ${COLORS}`}>
      {data.s.length > 1 && (
        <div className="mb-1 flex flex-wrap gap-x-3 gap-y-0.5">
          {data.s.map((s, i) => <span key={s.n} className="flex items-center gap-1.5 text-[color:var(--p-text-muted)]"><span className="size-[0.7em] rounded-[3px]" style={{ background: `var(--c${i + 1})` }} aria-hidden />{s.n}</span>)}
        </div>
      )}
      <div className="min-h-0 flex-1">{data.kind === "name" ? <Names data={data} money={m?.money} /> : <Plot data={data} line={(cfg.form ?? m?.form) === "line"} money={m?.money} name={name} />}</div>
      <div className="sr-only"><Table data={data} money={m?.money} /></div>
    </div>
  );
}

function Names({ data, money }: { data: ChartData; money?: boolean }) {
  const v = data.s[0]?.v ?? [], max = Math.max(...v, 0) || 1;
  return (
    <ul aria-hidden className="grid h-full content-start gap-[0.55em] overflow-y-auto pr-1 touch-pan-y touch-pinch-zoom">
      {data.x.map((x, i) => (
        <li key={x} title={`${x}: ${amount(v[i] ?? 0, money)}`}>
          <div className="flex items-baseline justify-between gap-2"><span className={`truncate ${i === data.mark ? "font-bold" : ""}`}>{x}</span><span className="shrink-0 font-semibold tabular-nums">{amount(v[i] ?? 0, money)}</span></div>
          <div className="mt-[0.2em] h-[0.6em]"><div className="h-full rounded-r-[4px]" style={{ width: `${((v[i] ?? 0) / max) * 100}%`, minWidth: v[i] ? 2 : 0, background: i === data.mark ? "var(--c2)" : "var(--c1)" }} /></div>
        </li>
      ))}
    </ul>
  );
}

function Plot({ data, line, money, name }: { data: ChartData; line: boolean; money?: boolean; name: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [{ w, h, px }, setSize] = useState({ w: 0, h: 0, px: 12 });
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const o = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight, px: Math.max(10, parseFloat(getComputedStyle(el).fontSize) * 0.86) }));
    o.observe(el);
    return () => o.disconnect();
  }, []);

  const g = useMemo(() => {
    const n = data.x.length, max = Math.max(...data.s.flatMap((s) => s.v), 0);
    const ys = ticks(max, h < 130 ? 2 : h < 220 ? 3 : 4, data.s.every((s) => s.v.every(Number.isInteger))), top = ys.at(-1) || 1;
    const left = Math.ceil(Math.max(...ys.map((y) => compact(y, money).length)) * px * 0.6 + 8), right = 8, up = px * 0.9 + 6, bottom = px + 8;
    const iw = Math.max(1, w - left - right), ih = Math.max(1, h - up - bottom);
    // Real distance between dates, so a gap in the meetings shows as a gap.
    const t = data.x.map((d) => Date.parse(`${d}T12:00:00Z`)), span = Math.max(1, t[n - 1]! - t[0]!);
    const band = iw / n;
    const X = (i: number) => (line ? (n === 1 ? left + iw / 2 : left + ((t[i]! - t[0]!) / span) * iw) : left + band * (i + 0.5));
    const Y = (v: number) => up + ih - (v / top) * ih;
    // As many dates as fit without touching, always counting back from the latest.
    const room = Math.max(1, Math.floor(iw / (px * (data.kind === "month" || data.kind === "match" ? 3.4 : 4.6)))), every = Math.ceil(n / room);
    const labels: number[] = [], apart = px * (data.kind === "month" ? 3.4 : 4.6);
    for (let i = n - 1; i >= 0; i -= line ? 1 : every) if (!labels.length || !line || X(labels.at(-1)!) - X(i) >= Math.max(apart, iw / 9)) labels.push(i);
    return { n, ys, left, right, up, ih, iw, band, X, Y, labels, base: up + ih };
  }, [data, w, h, px, line, money]);

  const near = (clientX: number) => {
    const r = box.current!.getBoundingClientRect(), x = clientX - r.left;
    let best = 0;
    for (let i = 1; i < g.n; i++) if (Math.abs(g.X(i) - x) < Math.abs(g.X(best) - x)) best = i;
    setAt(best);
  };
  const keys = (e: KeyboardEvent) => {
    const d = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (!d) return;
    e.preventDefault();
    setAt((i) => Math.min(g.n - 1, Math.max(0, (i ?? g.n) + d)));
  };
  const k = data.s.length;
  const cw = Math.min(24, Math.max(2, (g.band - Math.max(3, g.band * 0.25) - 2 * (k - 1)) / k));
  const i = at !== null && at < g.n ? at : null;
  // Label only the latest point; the pointer reads out the rest.
  const last = g.n - 1, lastY = data.s[0]?.v[last] ?? 0;
  return (
    <div ref={box} role="img" tabIndex={0} aria-label={`Graph: ${name}. Latest: ${data.s.map((s) => `${s.n} ${amount(s.v[last] ?? 0, money)}`).join(", ")}. Arrow keys read each point.`}
      onPointerMove={(e: PointerEvent) => near(e.clientX)} onPointerDown={(e: PointerEvent) => near(e.clientX)} onPointerLeave={() => setAt(null)} onKeyDown={keys} onBlur={() => setAt(null)}
      className="relative h-full min-h-[70px] w-full">
      {w > 0 && h > 0 && (
        <svg width={w} height={h} aria-hidden className="absolute inset-0 block" style={{ fontSize: px }}>
          {g.ys.map((y) => (
            <g key={y}>
              <line x1={g.left} x2={w - g.right} y1={g.Y(y)} y2={g.Y(y)} stroke={y === 0 ? "var(--p-border-strong)" : "var(--p-border)"} strokeWidth="1" />
              <text x={g.left - 6} y={g.Y(y) + px * 0.35} textAnchor="end" fill={muted} className="tabular-nums">{compact(y, money)}</text>
            </g>
          ))}
          {g.labels.map((n) => {
            const half = short(data.x[n]!, data.kind).length * px * 0.28, x = Math.min(w - half - 1, Math.max(half + 1, g.X(n)));
            return <text key={n} x={x} y={h - 3} textAnchor="middle" fill={muted}>{short(data.x[n]!, data.kind)}</text>;
          })}
          {i !== null && (line
            ? <line x1={g.X(i)} x2={g.X(i)} y1={g.up} y2={g.base} stroke="var(--p-text-faint)" strokeWidth="1" />
            : <rect x={g.X(i) - g.band / 2} y={g.up} width={g.band} height={g.ih} fill="var(--p-hint-bg)" />)}
          {data.s.map((s, si) => line ? (
            <g key={s.n}>
              <polyline points={s.v.map((v, n) => `${g.X(n)},${g.Y(v)}`).join(" ")} fill="none" stroke={`var(--c${si + 1})`} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
              {[last, ...(i !== null && i !== last ? [i] : [])].map((n) => <circle key={n} cx={g.X(n)} cy={g.Y(s.v[n] ?? 0)} r="4" fill={`var(--c${si + 1})`} stroke="var(--p-surface)" strokeWidth="2" />)}
            </g>
          ) : s.v.map((v, n) => v > 0 && <path key={`${s.n}${n}`} d={column(g.X(n) - (k * cw + (k - 1) * 2) / 2 + si * (cw + 2), g.Y(v), cw, g.base - g.Y(v))} fill={`var(--c${si + 1})`} />))}
          {k === 1 && i === null && lastY > 0 && (
            <text x={Math.min(w - 4, g.X(last) + (line ? 4 : 0))} y={g.Y(lastY) - 7} textAnchor={line ? "end" : "middle"} fill="var(--p-text)" fontWeight="700" className="tabular-nums">{compact(lastY, money)}</text>
          )}
        </svg>
      )}
      {i !== null && w > 0 && (
        <div className="portal-surface pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-md border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] px-2 py-1 text-[color:var(--p-text)] shadow-lg"
          style={g.X(i) > w / 2 ? { right: w - g.X(i) + 10 } : { left: g.X(i) + 10 }}>
          <div className="text-[color:var(--p-text-muted)]">{long(data.x[i]!, data.kind)}</div>
          {data.s.map((s, n) => <div key={s.n} className="flex items-center gap-1.5"><span className="h-[3px] w-3 rounded" style={{ background: `var(--c${n + 1})` }} /><b className="tabular-nums">{amount(s.v[i] ?? 0, money)}</b><span className="text-[color:var(--p-text-muted)]">{s.n.toLowerCase()}</span></div>)}
        </div>
      )}
    </div>
  );
}

function Table({ data, money }: { data: ChartData; money?: boolean }) {
  // The latest first: that's what people look for.
  const rows = data.x.map((x, i) => ({ x, i }));
  if (data.kind !== "name") rows.reverse();
  return (
    <div className="h-full overflow-y-auto touch-pan-y touch-pinch-zoom">
      <table className="w-full text-left">
        <thead><tr className="text-[color:var(--p-text-muted)]"><th className="py-1 font-semibold">{data.kind === "name" ? "Name" : data.kind === "match" ? "Match" : data.kind === "month" ? "Month" : data.kind === "week" ? "Week of" : "Date"}</th>{data.s.map((s) => <th key={s.n} className="py-1 pl-2 text-right font-semibold">{s.n}</th>)}</tr></thead>
        <tbody>{rows.map(({ x, i }) => <tr key={x} className="border-t border-[color:var(--p-border)]"><td className="py-1">{data.kind === "match" ? matchName(x) : data.kind === "name" ? x : short(x, data.kind)}</td>{data.s.map((s) => <td key={s.n} className="py-1 pl-2 text-right tabular-nums">{amount(s.v[i] ?? 0, money)}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
