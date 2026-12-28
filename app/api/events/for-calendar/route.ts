// Calendar form and event panel: is there a team event for this occurrence, and can I make one?
// Without ?event= it only answers whether I can (for a Calendar event that isn't saved yet).
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/utils/supabase/server";

const HEADERS = { "Cache-Control": "no-store" };

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const id = q.get("event") ?? "";
  if (id && !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "bad" }, { status: 400 });
  const sb = await createClient();
  const [{ data: cal }, { data: canCreate }, { data: types }] = await Promise.all([
    id ? sb.from("calendar_events").select("rrule").eq("id", id).maybeSingle() : Promise.resolve({ data: null }),
    sb.rpc("evt_can", { want: "create" }),
    sb.from("evt_types").select("key, name").eq("archived", false).order("sort"),
  ]);
  const mine = { canCreate: canCreate === true, types: canCreate === true ? types ?? [] : [] };
  if (!id) return NextResponse.json({ event: null, ...mine }, { headers: HEADERS });
  if (!cal) return NextResponse.json({ event: null, canCreate: false, types: [] }, { headers: HEADERS });
  const occRaw = q.get("occ") ?? "";
  const occ = cal.rrule && occRaw && !Number.isNaN(Date.parse(occRaw)) ? new Date(occRaw).toISOString() : "";
  const { data: ev } = await sb.from("evt_events").select("id, status, type_key, location, summary").eq("calendar_event_id", id).eq("occurrence", occ)
    .not("status", "in", "(declined,cancelled)").maybeSingle();
  if (!ev) return NextResponse.json({ event: null, ...mine }, { headers: HEADERS });
  const [{ count }, { data: manages }] = await Promise.all([
    sb.from("evt_signups").select("id", { count: "exact", head: true }).eq("event_id", ev.id).eq("status", "going"),
    sb.rpc("evt_manages", { e: ev.id }),
  ]);
  const missing = [!ev.location && "where it is", !ev.summary && "what the crew will do"].filter(Boolean);
  return NextResponse.json({
    event: { id: ev.id, status: ev.status, type: ev.type_key, going: count ?? 0, manages: manages === true, missing }, ...mine,
  }, { headers: HEADERS });
}
