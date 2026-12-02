// The season cashflow Sankey, drawn as plain SVG on the server. Clicking a node with
// children opens it (a link that adds it to ?open=), so there's no client code.
import { money } from "@/lib/finance";
import { layoutSankey, type SankeyData, type SankeyNode } from "@/lib/finance-sankey";

const W = 1000;

export default function Sankey({ data, hrefFor, title }: {
  data: SankeyData;
  /** Where a click on a node goes (toggle open, or the ledger), or null for no link. */
  hrefFor: (n: SankeyNode) => string | null;
  title: string;
}) {
  if (!data.nodes.length) return null;
  const L = layoutSankey(data, W);
  const lastCol = L.cols - 1;
  const totalIn = data.totalIn || 1;
  const pct = (v: number) => `${Math.round((v / totalIn) * 1000) / 10}%`;
  const label = (n: (typeof L.nodes)[number]) => {
    const isLeft = n.col === 0;
    const isRight = n.col === lastCol || n.kind === "unspent" || n.kind === "inkind" || (n.kind === "spend" && !n.open);
    const x = isLeft ? n.x - 8 : n.x + L.nodeW + 8;
    const y = n.y + n.h / 2 + 4;
    const anchor = isLeft ? "end" : "start";
    const halo = !isLeft && !isRight;
    const caret = n.expandable ? (n.open ? " ▾" : " ▸") : "";
    return (
      <text x={x} y={y} textAnchor={anchor} fontSize="12.5"
        className="fill-[color:var(--p-text)]"
        style={halo ? { paintOrder: "stroke", stroke: "var(--p-surface)", strokeWidth: 4, strokeLinejoin: "round" } : undefined}>
        <tspan fontWeight={n.kind === "fund" ? 700 : 600}>{n.label}{caret}</tspan>
        <tspan dx="6" className="fill-[color:var(--p-text-muted)]" fontFamily="var(--font-mono, monospace)" fontSize="11.5">{money(n.value)}</tspan>
      </text>
    );
  };
  return (
    <div className="overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${L.height}`} role="img" aria-label={title} className="min-w-[760px]" style={{ width: "100%", height: "auto" }}>
        <defs>
          <pattern id="fin-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="6" stroke="currentColor" strokeWidth="2" opacity="0.35" />
          </pattern>
        </defs>
        <g>
          {L.links.map((l, i) => {
            const s = data.nodes.find((n) => n.id === l.from)!;
            const t = data.nodes.find((n) => n.id === l.to)!;
            return (
              <path key={i} d={l.path} fill={l.color} fillOpacity={l.pledged ? 0.14 : 0.32}
                stroke={l.pledged ? l.color : "none"} strokeOpacity={0.6} strokeDasharray={l.pledged ? "4 3" : undefined} strokeWidth={l.pledged ? 1 : 0}
                className="transition-[fill-opacity] hover:[fill-opacity:0.55]">
                <title>{`${s.label} → ${t.label}: ${money(l.value)}${l.pledged ? " (promised, not received or not paid yet)" : ""} · ${pct(l.value)} of money in`}</title>
              </path>
            );
          })}
        </g>
        <g>
          {L.nodes.map((n) => {
            const href = hrefFor(n);
            const body = (
              <g>
                <rect x={n.x} y={n.y} width={L.nodeW} height={n.h} rx="2" fill={n.kind === "unspent" ? "none" : n.color}
                  stroke={n.kind === "unspent" ? "var(--p-text-faint)" : "none"} strokeDasharray={n.kind === "unspent" ? "3 2" : undefined}>
                  <title>{`${n.label}: ${money(n.value)}`}</title>
                </rect>
                {label(n)}
              </g>
            );
            return href ? (
              <a key={n.id} href={href} className="cursor-pointer [&:hover_text]:underline" aria-label={`${n.label}, ${money(n.value)}${n.expandable ? (n.open ? ", click to close" : ", click to open") : ""}`}>
                {body}
              </a>
            ) : (
              <g key={n.id}>{body}</g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}
