// Leaderboard list (server component, no client JS).
import Avatar from "@/components/profile/Avatar";
import { hours, subteamColor, type HoursFormat } from "@/lib/attendance";
import type { BoardRow } from "@/lib/attendance-server";

const MEDAL = ["🥇", "🥈", "🥉"];

function Row({ r, i, max, meId, showDays, fmt }: { r: BoardRow; i: number; max: number; meId: string; showDays: boolean; fmt: HoursFormat }) {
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
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[color:var(--p-border)]">
          <div className="h-full rounded-full" style={{ width: `${(r.hours / max) * 100}%`, background: color }} />
        </div>
      </div>
      <div className="text-right">
        <div className="font-mono text-sm font-semibold tabular-nums text-[color:var(--p-text)]">{hours(r.hours, fmt)}</div>
        {showDays && <div className="text-[0.65rem] text-[color:var(--p-text-faint)]">{r.days} day{r.days === 1 ? "" : "s"}</div>}
      </div>
    </li>
  );
}


export function BoardList({ rows, meId, limit, showDays = true, fmt = "d2" }: { rows: BoardRow[]; meId: string; limit?: number; showDays?: boolean; fmt?: HoursFormat }) {
  const shown = limit ? rows.slice(0, limit) : rows;
  const max = Math.max(1, ...rows.map((r) => r.hours));
  const mineIdx = rows.findIndex((r) => r.member_id === meId);
  const extra = limit && mineIdx >= limit ? rows[mineIdx] : null;
  if (!rows.length) return <p className="text-sm text-[color:var(--p-text-muted)]">No hours yet for this stretch.</p>;
  return (
    <ol className="space-y-0.5">
      {shown.map((r, i) => <Row key={r.member_id} r={r} i={i} max={max} meId={meId} showDays={showDays} fmt={fmt} />)}
      {extra && (
        <>
          <li className="px-2 text-center text-xs text-[color:var(--p-text-faint)]">⋯</li>
          <Row r={extra} i={mineIdx} max={max} meId={meId} showDays={showDays} fmt={fmt} />
        </>
      )}
    </ol>
  );
}
