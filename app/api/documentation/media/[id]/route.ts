// A Media photo at reading size, or small for a list (?s=400), for people who may see it here but may not be in the
// Shared drive. Nothing is stored: it comes from Drive, and the browser keeps it.
import { NextResponse, type NextRequest } from "next/server";
import { isUuid } from "@/lib/docs";
import { drivePicture, photoBytes, photoKeyOk } from "@/lib/docs-drive";
import { driveToken } from "@/lib/events-drive";
import { createAdminClient } from "@/utils/supabase/admin";
import { createClient } from "@/utils/supabase/server";

const none = (status: number) => new NextResponse(null, { status });

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, small = req.nextUrl.searchParams.get("s") === "400";
  if (!isUuid(id)) return none(404);
  const { data } = photoKeyOk(id, req.nextUrl.searchParams.get("k"))
    ? await createAdminClient().from("doc_items").select("drive:drive_id, mime").eq("id", id).eq("kind", "media").maybeSingle()
    : await (await createClient()).rpc("doc_drive_of", { p_media: id });
  const f = data as { drive: string; mime: string } | null;
  if (!f?.drive) return none(404);
  try {
    const token = await driveToken(), p = await drivePicture(token, f.drive, small ? 400 : 1600) ?? (f.mime.startsWith("image/") ? await photoBytes(token, f.drive) : null);
    // A small one's address changes when the photo does, so it can be kept longer.
    return p ? new NextResponse(p.body, { headers: { "Content-Type": p.type, "Cache-Control": `private, max-age=${small ? 2_592_000 : 604_800}`, "X-Content-Type-Options": "nosniff" } }) : none(404);
  } catch { return none(502); }
}
