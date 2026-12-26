// A photo (or a video's still) that was added to a page. It lives in Drive, and whoever may see the page may see it.
import { NextResponse, type NextRequest } from "next/server";
import { isUuid } from "@/lib/docs";
import { drivePicture, photoBytes, photoKeyOk } from "@/lib/docs-drive";
import { driveToken } from "@/lib/events-drive";
import { createAdminClient } from "@/utils/supabase/admin";
import { createClient } from "@/utils/supabase/server";

const none = (status: number) => new NextResponse(null, { status });

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) return none(404);
  const { data } = photoKeyOk(id, req.nextUrl.searchParams.get("k"))
    ? await createAdminClient().from("doc_files").select("drive:drive_id, mime").eq("id", id).maybeSingle()
    : await (await createClient()).rpc("doc_drive_of", { p_file: id });
  const f = data as { drive: string; mime: string } | null;
  if (!f) return none(404);
  try {
    const token = await driveToken(), p = f.mime.startsWith("image/") ? await photoBytes(token, f.drive) ?? await drivePicture(token, f.drive, 1600) : await drivePicture(token, f.drive, 1600);
    return p ? new NextResponse(p.body, { headers: { "Content-Type": p.type, "Cache-Control": "private, max-age=604800", "X-Content-Type-Options": "nosniff" } }) : none(404);
  } catch { return none(502); }
}
