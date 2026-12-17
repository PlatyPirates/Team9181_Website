// Calendar event panel: is there a team event (sign-up sheet) for this occurrence, and can I add one?
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/utils/supabase/server";

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const id = q.get("event") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "bad" }, { status: 400 });
  const sb = await createClient();
  const [{ data: cal }, { data: canCreate }] = await Promise.all([
    sb.from("calendar_events").select("rrule").eq("id", id).maybeSingle(),
    sb.rpc("evt_can", { want: "create" }),
  ]);
  if (!cal) return NextResponse.json({ event: null, canCreate: false }, { headers: { "Cache-Control": "no-store" } });
  const occRaw = q.get("occ") ?? "";
  const occ = cal.rrule && occRaw && !Number.isNaN(Date.parse(occRaw)) ? new Date(occRaw).toISOString() : "";
  const { data: ev } = await sb.from("evt_events").select("id, status").eq("calendar_event_id", id).eq("occurrence", occ)
    .not("status", "in", "(declined,cancelled)").maybeSingle();
  let going = 0;
  if (ev) {
    const { count } = await sb.from("evt_signups").select("id", { count: "exact", head: true }).eq("event_id", ev.id).eq("status", "going");
    going = count ?? 0;
  }
  return NextResponse.json({ event: ev ? { id: ev.id, status: ev.status, going } : null, canCreate: canCreate === true }, { headers: { "Cache-Control": "no-store" } });
}
