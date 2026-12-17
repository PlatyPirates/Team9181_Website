import { NextResponse, type NextRequest } from "next/server";
import { getMember } from "@/lib/auth";
import { createClient } from "@/utils/supabase/server";
import { thumbnail } from "@/lib/events-drive";

/**
 * A photo or video's thumbnail from Google Drive. Members don't need Drive
 * access: the server fetches it with the team token after RLS confirms the
 * viewer can see the event. Cached in the browser for a day.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await getMember();
  if (!me || me.status !== "active" || !/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse(null, { status: 404 });
  const { data: m } = await (await createClient()).from("evt_media").select("drive_file_id").eq("id", id).maybeSingle();
  if (!m) return new NextResponse(null, { status: 404 });
  try {
    const t = await thumbnail(m.drive_file_id as string);
    if (!t) return new NextResponse(null, { status: 404 });
    return new NextResponse(t.body, { headers: { "Content-Type": t.type, "Cache-Control": "private, max-age=86400" } });
  } catch {
    return new NextResponse(null, { status: 502 });
  }
}
