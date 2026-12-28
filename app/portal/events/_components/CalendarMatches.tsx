"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { NEAR_DAYS, rankNear, whenLabel, type NearEvent, type RankedNear } from "@/lib/events";
import { btnCta, btnSmall, hintBox, muted } from "./ui";

/**
 * Under the date of a new team event: what's already on the Calendar that day (and around it),
 * so the two can be linked instead of the event going on the Calendar twice.
 */
export function CalendarMatches({ date, time, allDay, linked, onLink, onUnlink }: {
  date: string; /** Null until they pick a start time. */ time: string | null; allDay: boolean;
  linked: NearEvent | null; onLink: (ev: NearEvent) => void; onUnlink: () => void;
}) {
  const [found, setFound] = useState<{ date: string; events: NearEvent[] } | null>(null);
  const [around, setAround] = useState(false);
  const valid = /^20\d{2}-\d{2}-\d{2}$/.test(date);
  useEffect(() => {
    if (!valid) return;
    let alive = true;
    // Typing a date changes it a few times; ask once it settles.
    const t = setTimeout(() => {
      fetch(`/api/events/calendar-near?date=${date}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { events?: NearEvent[] } | null) => { if (alive && j?.events) setFound({ date, events: j.events }); })
        .catch(() => {});
    }, 300);
    return () => { alive = false; clearTimeout(t); };
  }, [date, valid]);
  const ranked = useMemo(() => (valid && found?.date === date ? rankNear(found.events, date, time, allDay) : null), [found, valid, date, time, allDay]);

  if (linked) {
    return (
      <div className={`${hintBox} flex flex-wrap items-center justify-between gap-3`}>
        <p className="min-w-0"><b>Linked to “{linked.title}” on the Calendar</b> ({whenLabel(linked.start, linked.end, linked.allDay)}{linked.recurring ? ", this date only" : ""}).
          <span className={`block text-xs ${muted}`}>It won&apos;t be added a second time. If you change the title, time or place here, the Calendar event changes too.</span></p>
        <button type="button" className={btnSmall} onClick={onUnlink}>Don&apos;t link</button>
      </div>
    );
  }
  if (!ranked || (!ranked.day.length && !ranked.around.length)) return null;
  const exact = ranked.day.filter((r) => r.match === "exact" && !r.ev.teamEventId);
  const rest = ranked.day.filter((r) => !exact.includes(r));
  const firstClose = rest.find((r) => r.match === "close");

  const row = (r: RankedNear) => (
    <li key={`${r.ev.id}|${r.ev.occurrence}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
      <span aria-hidden className="size-3 shrink-0 rounded-full" style={{ background: r.ev.color }} />
      <span className="min-w-0 flex-1 basis-40">
        <span className="font-semibold">{r.ev.title}</span>
        {r === firstClose && <b className="ml-2 whitespace-nowrap text-xs text-[color:var(--p-accent)]">Closest time</b>}
        <span className={`block text-xs ${muted}`}>{whenLabel(r.ev.start, r.ev.end, r.ev.allDay)}{r.ev.recurring ? " · repeats" : ""}{r.ev.location ? ` · ${r.ev.location}` : ""}</span>
      </span>
      {r.ev.teamEventId
        ? <Link href={`/portal/events/${r.ev.teamEventId}`} className="text-xs underline">Already a team event</Link>
        : <button type="button" className={btnSmall} onClick={() => onLink(r.ev)} aria-label={`Link to ${r.ev.title}`}>Link</button>}
    </li>
  );

  return (
    <section aria-label="Already on the Calendar" className="space-y-3 rounded-xl border border-[color:var(--p-border)] p-4 text-sm">
      {exact.map(({ ev }) => (
        <div key={`${ev.id}|${ev.occurrence}`} className={`${hintBox} flex flex-wrap items-center justify-between gap-3`}>
          <p className="min-w-0"><b>“{ev.title}” is on the Calendar at exactly this time.</b> Is it the same event?
            <span className={`block text-xs ${muted}`}>{whenLabel(ev.start, ev.end, ev.allDay)}{ev.location ? ` · ${ev.location}` : ""}. Linking them keeps it from being on the Calendar twice.</span></p>
          <button type="button" className={btnCta} onClick={() => onLink(ev)}>Yes, link them</button>
        </div>
      ))}
      {rest.length > 0 && (
        <div>
          <p className="font-semibold">{exact.length ? "Also on the Calendar that day" : "Already on the Calendar that day"}</p>
          <p className={`text-xs ${muted}`}>Is it one of these? Link it to fill in its details and keep it from being added twice.</p>
          <ul className="mt-1 divide-y divide-[color:var(--p-border)]">{rest.map(row)}</ul>
        </div>
      )}
      {!ranked.day.length && <p className={muted}>Nothing on the Calendar that day.</p>}
      {ranked.around.length > 0 && (
        <div>
          <button type="button" className="text-sm font-semibold underline" aria-expanded={around} onClick={() => setAround(!around)}>
            {around ? "Hide the days around it" : `Not sure of the day? See ${ranked.around.length} within ${NEAR_DAYS} days`}
          </button>
          {around && <ul className="mt-1 divide-y divide-[color:var(--p-border)]">{ranked.around.map(row)}</ul>}
        </div>
      )}
    </section>
  );
}
