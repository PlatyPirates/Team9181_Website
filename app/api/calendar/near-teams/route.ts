// Calendar event form: team events around a date, so an event can be linked to one instead of made twice.
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { getMember } from "@/lib/auth";
import { SIMILAR_DAYS, fromWall, type NearTeamEvent } from "@/lib/events";

const HEADERS = { "Cache-Control": "private, no-store" };

export async function GET(req: NextRequest) {
  const member = await getMember();
  if (!member || member.status !== "active") return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const noon = fromWall(req.nextUrl.searchParams.get("date") ?? "", "12:00");
  if (!noon) return NextResponse.json({ error: "Pick a date." }, { status: 400 });
  const span = (SIMILAR_DAYS + 1) * 86400_000;
  const sb = await createClient();
  // Read with their own rights: drafts they can't see aren't suggested.
  const { data: evs, error } = await sb.from("evt_events")
    .select("id, title, status, location, summary, starts_at, ends_at, all_day, calendar_event_id, occurrence")
    .in("status", ["draft", "open", "closed"])
    .lt("starts_at", new Date(Date.parse(noon) + span).toISOString()).gt("ends_at", new Date(Date.parse(noon) - span).toISOString())
    .order("starts_at").limit(200);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const ids = (evs ?? []).map((e) => e.id as string);
  const [{ data: any }, { data: use }, { data: org }] = await Promise.all([
    sb.rpc("evt_can", { want: "edit_any" }),
    sb.rpc("evt_can", { want: "use" }),
    ids.length ? sb.from("evt_organizers").select("event_id").eq("member_id", member.id).in("event_id", ids) : Promise.resolve({ data: [] }),
  ]);
  const mine = new Set(use === true ? (org ?? []).map((o) => o.event_id as string) : []);
  const events: NearTeamEvent[] = (evs ?? []).map((e) => ({
    id: e.id as string, title: e.title as string, status: e.status as NearTeamEvent["status"],
    start: e.starts_at as string, end: e.ends_at as string, allDay: !!e.all_day,
    location: e.location as string | null, description: e.summary as string | null,
    manages: any === true || mine.has(e.id as string),
    calendarId: e.calendar_event_id as string | null, occurrence: (e.occurrence as string) ?? "",
  }));
  return NextResponse.json({ events }, { headers: HEADERS });
}
