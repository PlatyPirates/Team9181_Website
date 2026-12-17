// A member's session list (server component).
import Link from "next/link";
import { REVIEW_LABEL, SOURCE_LABEL, clock, counts, dayLabel, duration, type HoursFormat, type SessionRow } from "@/lib/attendance";
import { Pill, table, td, th, muted } from "./ui";
import { DeleteEntry } from "./entry";

/** `deletable`: "own" = the member deletes their entries; "ask" = a mentor or Lead asks to delete a student's entry. */
export function SessionTable({ rows, fixLinks, editHref, fmt = "d2", deletable }: { rows: SessionRow[]; fixLinks?: boolean; editHref?: (s: SessionRow) => string; fmt?: HoursFormat; deletable?: "own" | "ask" }) {
  if (!rows.length) return <p className={`text-sm ${muted}`}>No sessions in this stretch.</p>;
  return (
    <div className="overflow-x-auto">
      <table className={table}>
        <thead>
          <tr><th className={th}>Day</th><th className={th}>In</th><th className={th}>Out</th><th className={th}>Time</th><th className={th}>How</th><th className={th} /></tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id} className={s.excluded ? "opacity-50" : ""}>
              <td className={td}>{dayLabel(s.started_at)}</td>
              <td className={`${td} tabular-nums`}>{clock(s.started_at)}</td>
              <td className={`${td} tabular-nums`}>{s.ended_at ? clock(s.ended_at) : <Pill tone="ok">on deck</Pill>}</td>
              <td className={`${td} font-mono tabular-nums ${counts(s) ? "" : "line-through opacity-60"}`} title={counts(s) ? undefined : "Not counted yet"}>{s.ended_at ? duration(Date.parse(s.ended_at) - Date.parse(s.started_at), fmt) : "–"}</td>
              <td className={td}>
                <span className="flex flex-wrap gap-1">
                  <span className={`text-xs ${muted}`}>{SOURCE_LABEL[s.source] ?? s.source}</span>
                  {s.kind === "tracked" && (
                    <Pill tone={s.review === "approved" ? "ok" : s.review === "declined" ? "bad" : "warn"}>tracked · {REVIEW_LABEL[s.review ?? ""] ?? s.review}</Pill>
                  )}
                  {s.kind === "event" && (
                    s.team_event_id
                      ? <Link href={`/portal/events/${s.team_event_id}`} className="no-underline"><Pill tone="ok">{s.hour_type ?? "event"} hours</Pill></Link>
                      : <Pill tone="ok">{s.hour_type ?? "event"} hours</Pill>
                  )}
                  {s.online && <Pill>online</Pill>}
                  {s.auto_closed && <Pill tone="warn">auto-closed</Pill>}
                  {s.excluded && <Pill tone="bad" >not counted{s.exclude_reason ? `: ${s.exclude_reason}` : ""}</Pill>}
                </span>
                {s.note && <span className={`mt-1 block max-w-md text-xs ${muted}`}>“{s.note}”</span>}
              </td>
              <td className={`${td} whitespace-nowrap text-right text-xs`}>
                {fixLinks && <Link className="text-[color:var(--p-accent)] hover:underline" href={`/portal/attendance/fix?session=${s.id}&kind=${s.ended_at ? "out" : "in"}`}>Fix time</Link>}
                {editHref && <Link className="text-[color:var(--p-accent)] hover:underline" href={editHref(s)}>Edit</Link>}
                {deletable && <span className={fixLinks || editHref ? "ml-3" : ""}><DeleteEntry id={s.id} mode={deletable} /></span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
