// Small server-rendered charts for the Finances pages (theme tokens, no client code).
import { money, seasonLabel, type BudgetRow } from "@/lib/finance";
import { Swatch } from "./ui";

// ---------------------------------------------------------------- budget vs actual

export function BudgetBars({ rows, direction }: { rows: BudgetRow[]; direction: "in" | "out" }) {
  const flat = (r: BudgetRow): number[] => [r.budget ?? 0, r.actual + r.committed, ...r.children.flatMap(flat)];
  const max = Math.max(1, ...rows.flatMap(flat));
  const Bar = ({ r, depth }: { r: BudgetRow; depth: number }) => {
    const over = r.budget != null && r.actual + r.committed > r.budget;
    const good = direction === "in" ? !over && r.budget != null && r.actual >= r.budget : !over;
    const left = r.budget != null ? r.budget - r.actual - r.committed : null;
    const line = (
      <div className="grid grid-cols-[minmax(120px,220px)_1fr_auto] items-center gap-3 py-1.5" style={{ paddingLeft: depth * 18 }}>
        <span className="flex min-w-0 items-center gap-2 text-sm">
          <Swatch color={r.color} />
          <span className={`truncate ${depth ? "" : "font-semibold"}`}>{r.label}</span>
        </span>
        <span className="relative h-4 rounded bg-[color:var(--p-border)]/40" aria-hidden>
          <span className="absolute inset-y-0 left-0 rounded" style={{ width: `${(r.actual / max) * 100}%`, background: r.color, opacity: 0.85 }} />
          {r.committed > 0 && (
            <span className="absolute inset-y-0 rounded opacity-40" style={{ left: `${(r.actual / max) * 100}%`, width: `${(r.committed / max) * 100}%`, background: r.color }} />
          )}
          {r.budget != null && (
            <span className="absolute -inset-y-1 w-[2px] bg-[color:var(--p-text)]" style={{ left: `calc(${(r.budget / max) * 100}% - 1px)` }} />
          )}
        </span>
        <span className="whitespace-nowrap text-right font-mono text-xs tabular-nums">
          <span className={over && direction === "out" ? "font-bold text-[color:var(--p-error-text)]" : good && direction === "in" ? "font-bold text-[#2f6b3a] [[data-portal-theme=dark]_&]:text-[#7fc48c]" : ""}>
            {money(r.actual + r.committed)}
          </span>
          <span className="text-[color:var(--p-text-muted)]"> / {r.budget != null ? money(r.budget) : "no budget"}</span>
          {left != null && direction === "out" && (
            <span className={`block text-[0.65rem] ${left < 0 ? "text-[color:var(--p-error-text)]" : "text-[color:var(--p-text-muted)]"}`}>
              {left < 0 ? `${money(-left)} over` : `${money(left)} left`}
            </span>
          )}
        </span>
      </div>
    );
    if (!r.children.length) return line;
    return (
      <details className="group">
        <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">{line}</summary>
        {r.children.map((c) => <Bar key={c.id} r={c} depth={depth + 1} />)}
      </details>
    );
  };
  return (
    <div className="divide-y divide-[color:var(--p-border)]">
      {rows.map((r) => <Bar key={r.id} r={r} depth={0} />)}
      <p className="pt-2 text-xs text-[color:var(--p-text-muted)]">
        Bar = {direction === "in" ? "received" : "paid"}{direction === "out" ? ", faded part = approved but not paid" : ""}. Black tick = budget. Click a row with ▸ to see its categories.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- season over season

export function TrendChart({ seasons, streams, spent }: {
  seasons: string[]; // oldest first
  streams: { id: string; label: string; color: string; values: number[] }[];
  spent: number[];
}) {
  const W = 760, H = 300, left = 64, right = 16, top = 16, bottom = 40;
  const totals = seasons.map((_, i) => streams.reduce((s, st) => s + (st.values[i] ?? 0), 0));
  const max = Math.max(1, ...totals, ...spent);
  const step = niceStep(max);
  const top2 = Math.ceil(max / step) * step;
  const y = (v: number) => top + (H - top - bottom) * (1 - v / top2);
  const band = (W - left - right) / Math.max(1, seasons.length);
  const bw = Math.min(64, band * 0.55);
  const ticks = Array.from({ length: Math.round(top2 / step) + 1 }, (_, i) => i * step);
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Money in by source and money spent, by season" style={{ width: "100%", height: "auto" }}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={left} x2={W - right} y1={y(t)} y2={y(t)} className="stroke-[color:var(--p-border)]" strokeWidth="1" />
            <text x={left - 8} y={y(t) + 4} textAnchor="end" fontSize="11" className="fill-[color:var(--p-text-muted)]">{short(t)}</text>
          </g>
        ))}
        {seasons.map((s, i) => {
          const cx = left + band * i + band / 2;
          let acc = 0;
          return (
            <g key={s}>
              {streams.map((st) => {
                const v = st.values[i] ?? 0;
                if (v <= 0) return null;
                const y1 = y(acc + v), y0 = y(acc);
                acc += v;
                return (
                  <rect key={st.id} x={cx - bw / 2} y={y1} width={bw} height={Math.max(y0 - y1, 0.5)} fill={st.color} fillOpacity="0.85">
                    <title>{`${seasonLabel(s)} · ${st.label}: ${money(v)}`}</title>
                  </rect>
                );
              })}
              <line x1={cx - bw / 2 - 6} x2={cx + bw / 2 + 6} y1={y(spent[i] ?? 0)} y2={y(spent[i] ?? 0)} className="stroke-[color:var(--p-text)]" strokeWidth="2.5">
                <title>{`${seasonLabel(s)} · spent ${money(spent[i] ?? 0)}`}</title>
              </line>
              <text x={cx} y={H - bottom + 18} textAnchor="middle" fontSize="12" className="fill-[color:var(--p-text)]">{seasonLabel(s)}</text>
              <text x={cx} y={y(totals[i] ?? 0) - 6} textAnchor="middle" fontSize="11" className="fill-[color:var(--p-text-muted)]">{short(totals[i] ?? 0)}</text>
            </g>
          );
        })}
      </svg>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[color:var(--p-text-muted)]">
        {streams.map((s) => <span key={s.id} className="inline-flex items-center gap-1.5"><Swatch color={s.color} />{s.label}</span>)}
        <span className="inline-flex items-center gap-1.5"><span className="inline-block h-[3px] w-4 bg-[color:var(--p-text)]" />Spent</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- cash across the season

export function RunwayChart({ months, actual, projectedEnd, nowIndex }: {
  months: string[];          // 12 labels, season order
  actual: (number | null)[]; // balance at the end of each month, null after today
  projectedEnd: number | null;
  nowIndex: number;          // index of the current month, or -1 if the season is over / not started
}) {
  const W = 760, H = 260, left = 64, right = 24, top = 16, bottom = 34;
  const vals = [...actual.filter((v): v is number => v != null), projectedEnd ?? 0, 0];
  const min = Math.min(...vals), max = Math.max(...vals, 1);
  const step = niceStep(max - Math.min(min, 0));
  const lo = Math.floor(Math.min(min, 0) / step) * step, hi = Math.ceil(max / step) * step;
  const y = (v: number) => top + (H - top - bottom) * (1 - (v - lo) / (hi - lo || 1));
  const x = (i: number) => left + ((W - left - right) * i) / 11;
  const pts = actual.map((v, i) => (v == null ? null : `${x(i)},${y(v)}`)).filter(Boolean).join(" ");
  const lastI = actual.reduce<number>((acc, v, i) => (v != null ? i : acc), -1);
  const ticks: number[] = [];
  for (let t = lo; t <= hi + 1e-6; t += step) ticks.push(t);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Cash on hand through the season" style={{ width: "100%", height: "auto" }}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={left} x2={W - right} y1={y(t)} y2={y(t)} className={t === 0 ? "stroke-[color:var(--p-text-muted)]" : "stroke-[color:var(--p-border)]"} strokeWidth="1" />
          <text x={left - 8} y={y(t) + 4} textAnchor="end" fontSize="11" className="fill-[color:var(--p-text-muted)]">{short(t)}</text>
        </g>
      ))}
      {months.map((m, i) => (
        <text key={m + i} x={x(i)} y={H - bottom + 18} textAnchor="middle" fontSize="11" className={i === nowIndex ? "fill-[color:var(--p-text)] font-bold" : "fill-[color:var(--p-text-muted)]"}>{m}</text>
      ))}
      {pts && <polyline points={pts} fill="none" stroke="var(--p-cta-bg)" strokeWidth="2.5" strokeLinejoin="round" />}
      {actual.map((v, i) => v == null ? null : (
        <circle key={i} cx={x(i)} cy={y(v)} r="3" fill="var(--p-cta-bg)"><title>{`${months[i]}: ${money(v)}`}</title></circle>
      ))}
      {projectedEnd != null && lastI >= 0 && lastI < 11 && (
        <g>
          <line x1={x(lastI)} y1={y(actual[lastI]!)} x2={x(11)} y2={y(projectedEnd)} stroke="var(--p-cta-bg)" strokeWidth="2" strokeDasharray="6 5" />
          <circle cx={x(11)} cy={y(projectedEnd)} r="4" fill="none" stroke="var(--p-cta-bg)" strokeWidth="2">
            <title>{`Projected at season end: ${money(projectedEnd)}`}</title>
          </circle>
          <text x={x(11) - 6} y={y(projectedEnd) - 10} textAnchor="end" fontSize="11.5" className={projectedEnd < 0 ? "fill-[color:var(--p-error-text)] font-bold" : "fill-[color:var(--p-text)]"}>
            {`Projected ${money(projectedEnd)}`}
          </text>
        </g>
      )}
    </svg>
  );
}

function niceStep(range: number): number {
  const raw = Math.max(range, 1) / 4;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}
const short = (v: number) => (Math.abs(v) >= 1000 ? `$${Math.round(v / 100) / 10}k` : `$${Math.round(v)}`);
