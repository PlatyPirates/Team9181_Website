// New team event form: what's already on the Calendar around a date, so it can be linked instead of added twice.
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { getMember } from "@/lib/auth";
import { loadGridEvents } from "@/lib/calendar/server";
import { NEAR_DAYS, fromWall, type NearEvent } from "@/lib/events";

const HEADERS = { "Cache-Control": "private, no-store" };
const DAY = 86400_000;

export async function GET(req: NextRequest) {
  const member = await getMember();
  if (!member || member.status !== "active") return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const noon = fromWall(req.nextUrl.searchParams.get("date") ?? "", "12:00");
  if (!noon) return NextResponse.json({ error: "Pick a date." }, { status: 400 });
  const sb = await createClient();
  const { data: may } = await sb.rpc("evt_can", { want: "create" });
  if (may !== true) return NextResponse.json({ events: [] }, { headers: HEADERS });
  try {
    // Half a day of slack each side; the form sorts by Central date.
    const span = (NEAR_DAYS + 1) * DAY;
    const grid = (await loadGridEvents(sb, member.id, new Date(Date.parse(noon) - span).toISOString(), new Date(Date.parse(noon) + span).toISOString()))
      .filter((e) => !e.isPrivate && e.status === "approved");
    const ids = [...new Set(grid.map((e) => e.eventId))];
    // Dates that already have a team event, even one this person can't open.
    const linked = new Map<string, string>();
    if (ids.length) {
      const { data } = await createAdminClient().from("evt_events").select("id, calendar_event_id, occurrence")
        .in("calendar_event_id", ids).not("status", "in", "(declined,cancelled)");
      for (const r of data ?? []) linked.set(`${r.calendar_event_id}|${r.occurrence}`, r.id as string);
    }
    const events: NearEvent[] = grid.map((e) => ({
      id: e.eventId, occurrence: e.occurrence, title: e.title, start: e.start, end: e.end, allDay: e.allDay,
      location: e.location, description: e.description, recurring: e.recurring, color: e.color,
      teamEventId: linked.get(`${e.eventId}|${e.occurrence}`) ?? null,
    }));
    return NextResponse.json({ events }, { headers: HEADERS });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Couldn't load the Calendar." }, { status: 500 });
  }
}
