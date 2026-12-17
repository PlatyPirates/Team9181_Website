// The event's check-in secret, for the organizer's rotating QR code. Never cached.
import { NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const sb = await createClient();
  const [{ data: mg }, { data: ck }] = await Promise.all([sb.rpc("evt_manages", { e: id }), sb.rpc("evt_can", { want: "check_in" })]);
  if (mg !== true && ck !== true) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const admin = createAdminClient();
  await admin.from("evt_private").upsert({ event_id: id }, { onConflict: "event_id", ignoreDuplicates: true });
  const { data } = await admin.from("evt_private").select("checkin_secret").eq("event_id", id).maybeSingle();
  if (!data) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ secret: data.checkin_secret }, { headers: { "Cache-Control": "no-store" } });
}
