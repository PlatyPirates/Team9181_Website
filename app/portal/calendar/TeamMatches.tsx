"use client";
import { useEffect, useMemo, useState } from "react";
import { NEAR_DAYS, STATUS_LABEL, rankNear, whenLabel, type NearTeamEvent, type RankedNear } from "@/lib/events";
import { btnCta, btnSmall, hintBox, muted } from "./styles";

/**
 * In the Calendar form: team events around the same time or with a similar name, so the
 * two can be linked instead of made twice. (The Team Events form does the same the other way.)
 */
export default function TeamMatches({ calId, date, time, allDay, title, canLink, onLink }: {
  /** The Calendar event being edited; null for a new one. */
  calId: string | null;
  date: string; /** Null until they pick a start time. */ time: string | null; allDay: boolean; title: string;
  /** False while this event would wait for approval. */
  canLink: boolean;
  onLink: (ev: NearTeamEvent) => void;
}) {
  const [found, setFound] = useState<{ date: string; events: NearTeamEvent[] } | null>(null);
  const [around, setAround] = useState(false);
  const valid = /^20\d{2}-\d{2}-\d{2}$/.test(date);
  useEffect(() => {
    if (!valid) return;
    let alive = true;
    // Typing a date changes it a few times; ask once it settles.
    const t = setTimeout(() => {
      fetch(`/api/calendar/near-teams?date=${date}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { events?: NearTeamEvent[] } | null) => { if (alive && j?.events) setFound({ date, events: j.events }); })
        .catch(() => {});
    }, 300);
    return () => { alive = false; clearTimeout(t); };
  }, [date, valid]);
  const ranked = useMemo(() => (valid && found?.date === date ? rankNear(found.events, date, time, allDay, title) : null), [found, valid, date, time, allDay, title]);
  if (!ranked || (!ranked.day.length && !ranked.around.length)) return null;

  // One clear candidate is asked about; the rest are a list.
  const ask = ranked.day.filter((r) => r.match === "exact" || (r.similar && r.sameDay));
  const rest = ranked.day.filter((r) => !ask.includes(r));
  const firstClose = rest.find((r) => r.match === "close");
  // A new event for something that's already on the Calendar would only be a copy.
  const linkable = (ev: NearTeamEvent) => canLink && ev.manages && (calId !== null || !ev.calendarId);
  const openHref = (ev: NearTeamEvent) => (calId === null && ev.calendarId
    ? `/portal/calendar?event=${ev.calendarId}${ev.occurrence ? `&occ=${encodeURIComponent(ev.occurrence)}` : ""}`
    : `/portal/events/${ev.id}`);
  const facts = (ev: NearTeamEvent) => (
    <span className={`block text-xs ${muted}`}>
      {whenLabel(ev.start, ev.end, ev.allDay)}{ev.location ? ` · ${ev.location}` : ""} · {STATUS_LABEL[ev.status]}{ev.calendarId ? "" : " · not on the calendar"}
    </span>
  );
  const row = (r: RankedNear<NearTeamEvent>) => (
    <li key={r.ev.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
      <span className="min-w-0 flex-1 basis-40">
        <span className="font-semibold">{r.ev.title}</span>
        {(r === firstClose || r.similar) && <b className="ml-2 whitespace-nowrap text-xs text-[color:var(--p-accent)]">{r.similar ? "Similar name" : "Closest time"}</b>}
        {facts(r.ev)}
      </span>
      {linkable(r.ev)
        ? <button type="button" className={btnSmall} onClick={() => onLink(r.ev)} aria-label={`Link to ${r.ev.title}`}>Link</button>
        : <a href={openHref(r.ev)} target="_blank" rel="noreferrer" className="text-xs text-[color:var(--p-accent)] underline">{calId === null && r.ev.calendarId ? "Already on the calendar" : "Open"}</a>}
    </li>
  );

  return (
    <section aria-label="Already in Team Events" className="grid grid-cols-1 gap-3 border-t border-[color:var(--p-border)] pt-3">
      {ask.map((r) => (
        <div key={r.ev.id} className={`${hintBox} flex flex-wrap items-center justify-between gap-3`}>
          <p className="min-w-0 flex-1 basis-56">
            <b>{r.match === "exact" ? `“${r.ev.title}” in Team Events is at exactly this time.` : `“${r.ev.title}” in Team Events has a similar name, the same day.`}</b> Is it the same event?
            {facts(r.ev)}
            {calId === null && r.ev.calendarId && <span className={`block text-xs ${muted}`}>If it is, it&apos;s already on the calendar and you don&apos;t need to add it again.</span>}
          </p>
          {linkable(r.ev)
            ? <button type="button" className={btnCta} onClick={() => onLink(r.ev)}>Yes, link them</button>
            : <a href={openHref(r.ev)} target="_blank" rel="noreferrer" className={btnSmall}>{calId === null && r.ev.calendarId ? "See it on the calendar" : "Open it"}</a>}
        </div>
      ))}
      {rest.length > 0 && (
        <div>
          <p className="font-semibold">{ask.length ? "Other team events it could be" : "Is it one of these team events?"}</p>
          <ul className="mt-1 divide-y divide-[color:var(--p-border)]">{rest.map(row)}</ul>
        </div>
      )}
      {ranked.around.length > 0 && (
        <div>
          <button type="button" className="text-xs font-semibold underline" aria-expanded={around} onClick={() => setAround(!around)}>
            {around ? "Hide the days around it" : `See ${ranked.around.length} more team event${ranked.around.length === 1 ? "" : "s"} within ${NEAR_DAYS} days`}
          </button>
          {around && <ul className="mt-1 divide-y divide-[color:var(--p-border)]">{ranked.around.map(row)}</ul>}
        </div>
      )}
    </section>
  );
}
