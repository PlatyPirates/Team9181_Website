"use client";
import { DateTime } from "luxon";
import { longDay, ymd, type Attendance } from "@/lib/calendar/attendance";
import type { GridEvent } from "@/lib/calendar/types";
import Pop, { PopHead, spotOf, type Spot } from "./Pop";
import { PersonRow, STATUS_TEXT, StatusIcon, Totals } from "./WhosOut";
import { btnCta, btnGhost, muted } from "./styles";

/** One day: its events with my answer on each, and everyone who's out. */
export default function DaySheet({ day, spot, att, events, who, viewOnly, zone, onClose, onOpen, onStatus, onBlock, onNew }: {
  day: string; spot: Spot | null; att: Attendance; events: GridEvent[]; who: string; viewOnly: boolean; zone: string;
  onClose: () => void; onOpen: (e: GridEvent) => void; onStatus: (e: GridEvent, spot: Spot) => void; onBlock: () => void; onNew?: () => void;
}) {
  const out = att.out(day);
  const list = events.filter((e) => ymd(e.start) <= day && ymd(Date.parse(e.end) - 1) >= day).sort((a, b) => a.start.localeCompare(b.start));
  return (
    <Pop spot={spot} label={longDay(day)} onClose={onClose} width={340}>
      <PopHead title={longDay(day)} sub={out.length ? `${out.length} out` : "Nobody has blocked out this day"} onClose={onClose} />
      {list.length > 0 && (
        <ul className="grid gap-1.5">
          {list.map((e) => {
            const asks = att.asks(e);
            const st = att.status(who, e);
            return (
              <li key={`${e.eventId}|${e.occurrence}`} className="flex items-center gap-1 rounded-lg border-l-4 bg-[color:var(--p-hint-bg)] pr-1" style={{ borderColor: e.color }}>
                <button type="button" onClick={() => onOpen(e)} className="min-w-0 flex-1 px-2.5 py-2 text-left">
                  <b className="block truncate text-sm text-[color:var(--p-text)]">{e.title}</b>
                  <span className={`block text-xs ${muted}`}>{e.allDay ? "All day" : DateTime.fromISO(e.start).setZone(zone).toFormat("h:mm a")}</span>
                  {asks && <span className="mt-1 block"><Totals sum={att.summary(e)} /></span>}
                </button>
                {asks && !viewOnly && (
                  <button type="button" onClick={(x) => onStatus(e, spotOf(x.currentTarget))} aria-label={`Change my answer for ${e.title}. Now: ${STATUS_TEXT[st.is]}`} className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-[color:var(--p-surface)]">
                    <StatusIcon status={st} size={24} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {out.length > 0 && <ul className="grid grid-cols-2 gap-x-3 gap-y-2">{out.map((p) => <PersonRow key={p.id} p={p} />)}</ul>}
      <div className="flex flex-wrap gap-2">
        {!viewOnly && <button type="button" className={btnGhost} onClick={onBlock}>I&apos;m out this day</button>}
        {onNew && <button type="button" className={btnCta} onClick={onNew}>+ New event</button>}
      </div>
    </Pop>
  );
}
