// What a checklist can be linked to: team events, and every date on the Calendar that isn't one already.
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { getMember } from "@/lib/auth";
import { loadGridEvents } from "@/lib/calendar/server";
import type { EventLink } from "@/lib/checklists";

const HEADERS = { "Cache-Control": "private, no-store" };
// Days from today.
const SPANS = { past: [-90, -1], next: [-1, 120], later: [120, 400] } as const;

export async function GET(req: NextRequest) {
  const member = await getMember();
  if (!member || member.status !== "active") return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const when = req.nextUrl.searchParams.get("when");
  const [a, b] = SPANS[when === "past" || when === "later" ? when : "next"];
  const from = new Date(Date.now() + a * 86400_000).toISOString(), to = new Date(Date.now() + b * 86400_000).toISOString();
  const sb = await createClient();
  const { data: may } = await sb.rpc("chk_can", { want: "view" });
  if (may !== true) return NextResponse.json({ events: [] }, { headers: HEADERS });
  try {
    // Both are read with this person's own rights, so nothing they can't see is offered.
    const [team, grid] = await Promise.all([
      sb.from("evt_events").select("id, title, starts_at, ends_at, calendar_event_id, occurrence").in("status", ["draft", "open", "closed", "done"]).lt("starts_at", to).gt("ends_at", from).order("starts_at").limit(500),
      loadGridEvents(sb, from, to),
    ]);
    if (team.error) throw new Error(team.error.message);
    const rows = team.data ?? [], taken = new Set(rows.map((e) => `${e.calendar_event_id}|${e.occurrence}`));
    const events: EventLink[] = [
      ...rows.map((e) => ({ kind: "event" as const, id: e.id as string, occ: "", title: e.title as string, start: e.starts_at as string, end: e.ends_at as string })),
      ...grid.filter((e) => !e.isPrivate && e.status === "approved" && !taken.has(`${e.eventId}|${e.occurrence}`))
        .map((e) => ({ kind: "cal" as const, id: e.eventId, occ: e.occurrence, title: e.title, start: e.start, end: e.end })),
    ].sort((x, y) => Date.parse(x.start) - Date.parse(y.start));
    return NextResponse.json({ events }, { headers: HEADERS });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Couldn't load the events." }, { status: 500 });
  }
}
