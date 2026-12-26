// A photo at reading size, for people who may see it here but may not be in the Shared drive. The browser keeps it for a week.
import { NextResponse, type NextRequest } from "next/server";
import { isUuid } from "@/lib/docs";
import { drivePicture } from "@/lib/docs-drive";
import { driveToken } from "@/lib/events-drive";
import { createAdminClient } from "@/utils/supabase/admin";
import { createClient } from "@/utils/supabase/server";

const none = (status: number) => new NextResponse(null, { status });

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id) || (await (await createClient()).rpc("doc_sees", { p_id: id })).data !== true) return none(404);
  const { data } = await createAdminClient().from("doc_items").select("drive_id").eq("id", id).eq("kind", "media").maybeSingle();
  if (!data?.drive_id) return none(404);
  try {
    const p = await drivePicture(await driveToken(), data.drive_id as string, 1600);
    return p ? new NextResponse(p.body, { headers: { "Content-Type": p.type, "Cache-Control": "private, max-age=604800", "X-Content-Type-Options": "nosniff" } }) : none(404);
  } catch { return none(502); }
}
