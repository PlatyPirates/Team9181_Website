"use client";
import { useEffect, useState } from "react";
import { DateTime } from "luxon";
import { CAL_TZ } from "@/lib/calendar/types";
import { Eyebrow } from "@/components/ui";

export interface ListedEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location: string | null;
  description: string | null;
  category: string | null;
  color: string;
  linkUrl: string | null;
  /** Later dates of the same repeating event, not shown as their own rows. */
  moreDates: number;
}

const wall = (iso: string) => DateTime.fromISO(iso, { zone: "utc" }).setZone(CAL_TZ);

/** "Sat, Mar 14 · 9:00 AM – 5:00 PM CT", "Fri, Mar 13 – Sun, Mar 15", "Sat, Mar 14 · all day" */
function when(e: ListedEvent): string {
  const s = wall(e.start);
  let end = wall(e.end);
  if (e.allDay) {
    end = end.minus({ days: 1 });
    return end <= s || end.hasSame(s, "day") ? `${s.toFormat("ccc, LLL d")} · all day` : `${s.toFormat("ccc, LLL d")} – ${end.toFormat("ccc, LLL d")}`;
  }
  if (s.hasSame(end, "day")) return `${s.toFormat("ccc, LLL d")} · ${s.toFormat("h:mm a")} – ${end.toFormat("h:mm a")} CT`;
  return `${s.toFormat("ccc, LLL d, h:mm a")} – ${end.toFormat("ccc, LLL d, h:mm a")} CT`;
}

/** Next ~12 months of events in the "Public Events" categories, grouped by month. */
export default function PublicEventsList({ onOpen }: { onOpen: (e: ListedEvent) => void }) {
  const [events, setEvents] = useState<ListedEvent[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetch("/api/calendar/public/upcoming")
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error);
        setEvents(json.events as ListedEvent[]);
      })
      .catch(() => setFailed(true));
  }, []);

  if (failed) return null;

  const months: { label: string; items: ListedEvent[] }[] = [];
  for (const e of events ?? []) {
    const label = wall(e.start).toFormat("LLLL yyyy");
    const last = months[months.length - 1];
    if (last?.label === label) last.items.push(e);
    else months.push({ label, items: [e] });
  }

  return (
    <section aria-labelledby="upcoming-title" className="mt-10">
      <Eyebrow>Save the Date</Eyebrow>
      <h2 id="upcoming-title" className="mt-1 mb-2">Upcoming Events</h2>
      <p className="mt-0 mb-5 max-w-[62ch] text-charcoal">
        Competitions, outreach and other big events for the year ahead. Come cheer us on!
      </p>

      {events === null ? (
        <p className="text-fog">Loading events…</p>
      ) : months.length === 0 ? (
        <p className="rounded border border-maroon-deep/12 bg-cream p-5 text-charcoal shadow-card">
          Nothing scheduled yet. Check back soon, or subscribe below to get new events as they&apos;re added.
        </p>
      ) : (
        <div className="grid gap-7">
          {months.map((m) => (
            <div key={m.label}>
              <h3 className="mb-2 font-mono text-[0.8rem] font-semibold uppercase tracking-[0.14em] text-burgundy">{m.label}</h3>
              <ul className="m-0 grid list-none gap-2 p-0">
                {m.items.map((e) => {
                  const s = wall(e.start);
                  return (
                    <li key={e.id}>
                      <button
                        type="button"
                        onClick={() => onOpen(e)}
                        className="group flex w-full items-stretch gap-4 rounded border border-maroon-deep/12 bg-cream p-3 text-left shadow-card transition hover:border-maroon-deep/30 focus-visible:outline-2 focus-visible:outline-burgundy sm:p-4"
                      >
                        <span
                          className="flex w-14 shrink-0 flex-col items-center justify-center rounded border-l-4 bg-maroon-deep/5 py-1 leading-none"
                          style={{ borderLeftColor: e.color }}
                          aria-hidden="true"
                        >
                          <span className="font-mono text-[0.68rem] font-semibold uppercase tracking-[0.1em] text-burgundy">{s.toFormat("LLL")}</span>
                          <span className="mt-1 text-2xl font-bold text-maroon-deep">{s.toFormat("d")}</span>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span className="text-[1.05rem] font-semibold text-maroon-deep group-hover:underline">{e.title}</span>
                            {e.category && (
                              <span
                                className="inline-block rounded-full px-2 py-0.5 font-mono text-[0.62rem] uppercase tracking-[0.12em] text-white"
                                style={{ background: e.color }}
                              >
                                {e.category}
                              </span>
                            )}
                          </span>
                          <span className="mt-1 block text-sm text-charcoal">{when(e)}</span>
                          {e.location && <span className="mt-0.5 block truncate text-sm text-fog">{e.location}</span>}
                          {e.moreDates > 0 && (
                            <span className="mt-0.5 block text-xs text-fog">
                              Repeats · {e.moreDates} more {e.moreDates === 1 ? "date" : "dates"} on the calendar
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
