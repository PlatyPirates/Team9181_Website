// Leaderboard list (server component, no client JS).
import Avatar from "@/components/profile/Avatar";
import { hours, subteamColor, type HoursFormat } from "@/lib/attendance";
import type { BoardRow } from "@/lib/attendance-server";

const MEDAL = ["🥇", "🥈", "🥉"];

/** Kinds of hours in the breakdown bar, in stacking order. */
export const HOUR_KINDS = [
  { key: "h_meeting", label: "Shop meetings", color: "#6b1e2a" },
  { key: "h_tracked", label: "Tracked hours", color: "#0d9488" },
  { key: "h_service", label: "Service", color: "#15803d" },
  { key: "h_outreach", label: "Outreach", color: "#c2410c" },
  { key: "h_competition", label: "Competition", color: "#1e40af" },
] as const;

function Breakdown({ r, max, fmt }: { r: BoardRow; max: number; fmt: HoursFormat }) {
  const parts = HOUR_KINDS.map((k) => ({ ...k, h: Number(r[k.key] ?? 0) })).filter((k) => k.h > 0);
  const other = Math.max(0, r.hours - parts.reduce((a, k) => a + k.h, 0));
  const title = [...parts.map((k) => `${k.label}: ${hours(k.h, fmt)}`), ...(other > 0.05 ? [`Other: ${hours(other, fmt)}`] : [])].join(" · ");
  return (
    <div className="mt-1 flex h-2 overflow-hidden rounded-full bg-[color:var(--p-border)]" style={{ width: `${Math.max(2, (r.hours / max) * 100)}%` }} title={title} role="img" aria-label={title}>
      {parts.map((k) => <div key={k.key} className="h-full" style={{ width: `${(k.h / Math.max(r.hours, 0.0001)) * 100}%`, background: k.color }} />)}
    </div>
  );
}

/** Color key for the breakdown bar. */
export function HoursLegend() {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[color:var(--p-text-muted)]">
      {HOUR_KINDS.map((k) => (
        <li key={k.key} className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: k.color }} />{k.label}</li>
      ))}
    </ul>
  );
}

function Row({ r, i, max, meId, showDays, fmt, split }: { r: BoardRow; i: number; max: number; meId: string; showDays: boolean; fmt: HoursFormat; split: boolean }) {
  const color = subteamColor(r.subteams?.[0]);
  const me = r.member_id === meId;
  return (
    <li className={`flex items-center gap-3 rounded-lg px-2 py-1.5 ${me ? "bg-[color:var(--p-hint-bg)]" : ""}`}>
      <span className="w-7 text-center font-mono text-sm tabular-nums text-[color:var(--p-text-muted)]">{MEDAL[i] ?? i + 1}</span>
      <Avatar seed={r.member_id} config={r.avatar_config} size={32} name={r.name} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-sm font-semibold text-[color:var(--p-text)]">
          <span className="truncate">{r.name}{me ? " (you)" : ""}</span>
          {r.live && <span className="font-mono text-[0.55rem] uppercase tracking-[0.12em] text-[#15803d]" title="On deck now">● here</span>}
        </div>
        {split ? <Breakdown r={r} max={max} fmt={fmt} /> : (
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[color:var(--p-border)]">
            <div className="h-full rounded-full" style={{ width: `${(r.hours / max) * 100}%`, background: color }} />
          </div>
        )}
      </div>
      <div className="text-right">
        <div className="font-mono text-sm font-semibold tabular-nums text-[color:var(--p-text)]">{hours(r.hours, fmt)}</div>
        {showDays && <div className="text-[0.65rem] text-[color:var(--p-text-faint)]">{r.days} day{r.days === 1 ? "" : "s"}</div>}
      </div>
    </li>
  );
}


export function BoardList({ rows, meId, limit, showDays = true, fmt = "d2", split = false }: { rows: BoardRow[]; meId: string; limit?: number; showDays?: boolean; fmt?: HoursFormat; split?: boolean }) {
  const shown = limit ? rows.slice(0, limit) : rows;
  const max = Math.max(1, ...rows.map((r) => r.hours));
  const mineIdx = rows.findIndex((r) => r.member_id === meId);
  const extra = limit && mineIdx >= limit ? rows[mineIdx] : null;
  if (!rows.length) return <p className="text-sm text-[color:var(--p-text-muted)]">No hours yet for this stretch.</p>;
  return (
    <ol className="space-y-0.5">
      {shown.map((r, i) => <Row key={r.member_id} r={r} i={i} max={max} meId={meId} showDays={showDays} fmt={fmt} split={split} />)}
      {extra && (
        <>
          <li className="px-2 text-center text-xs text-[color:var(--p-text-faint)]">⋯</li>
          <Row r={extra} i={mineIdx} max={max} meId={meId} showDays={showDays} fmt={fmt} split={split} />
        </>
      )}
    </ol>
  );
}
