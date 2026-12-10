import { publicCacheHeader, publicCacheSeconds } from "@/lib/calendar/public-cache";
import { NextResponse, connection } from "next/server";
import { loadPublicEvents } from "@/lib/calendar/server";

const DAY_MS = 86400000;
const AHEAD_DAYS = 366;
const MAX_ITEMS = 60;

/**
 * "Upcoming events" list under the public calendar: the next year of public,
 * approved events whose category is marked Public Events (public_list).
 * A repeating series shows once (its next date) with a count of later dates,
 * so a weekly event can't crowd out the big ones.
 */
export async function GET() {
  await connection(); // "now" is per request, never baked in at build time
  const now = Date.now();
  try {
    const occs = await loadPublicEvents(new Date(now).toISOString(), new Date(now + AHEAD_DAYS * DAY_MS).toISOString(), {
      onlyListed: true,
    });
    occs.sort((a, b) => a.start.localeCompare(b.start));

    const bySeries = new Map<string, { first: (typeof occs)[number]; more: number }>();
    for (const o of occs) {
      if (Date.parse(o.end) <= now) continue;
      const hit = bySeries.get(o.eventId);
      if (hit) hit.more += 1;
      else bySeries.set(o.eventId, { first: o, more: 0 });
    }

    const events = [...bySeries.values()].slice(0, MAX_ITEMS).map(({ first: o, more }) => ({
      id: `${o.eventId}|${o.occurrence}`,
      title: o.title,
      start: o.start,
      end: o.end,
      allDay: o.allDay,
      location: o.location,
      description: o.description,
      category: o.category,
      color: o.color,
      linkUrl: o.linkUrl,
      moreDates: more,
    }));

    return NextResponse.json({ events }, { headers: { "Cache-Control": publicCacheHeader(await publicCacheSeconds()) } });
  } catch (err) {
    console.error("[calendar] public upcoming failed", err);
    return NextResponse.json({ error: "Couldn't load events." }, { status: 500 });
  }
}
