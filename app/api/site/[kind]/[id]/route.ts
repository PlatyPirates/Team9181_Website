// A photo, a video's still or a file on the public season pages. It's fetched with the team's Google account, so visitors
// need no Google account and never reach the team's Drive. site_file() gives nothing unless it is approved and its season
// is published.
import { NextResponse } from "next/server";
import { isUuid } from "@/lib/docs";
import { WEB_PHOTO, drivePicture, photoBytes } from "@/lib/docs-drive";
import { driveToken } from "@/lib/events-drive";
import { createAdminClient } from "@/utils/supabase/admin";

export const maxDuration = 60;
const none = (status: number) => new NextResponse(null, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params;
  if (!isUuid(id) || (kind !== "item" && kind !== "file")) return none(404);
  const small = new URL(req.url).searchParams.get("s") === "800";
  try {
    const { data } = await createAdminClient().rpc("site_file", { p_kind: kind, p_id: id });
    const f = data as { drive: string | null; mime: string; name: string; kind: string; first?: string | null } | null;
    if (!f || (!f.drive && !f.first)) return none(404);
    const token = await driveToken(), keep = { "Cache-Control": "public, max-age=600, s-maxage=3600", "X-Content-Type-Options": "nosniff" };
    if (f.kind === "media" || f.kind === "file") {
      // Always Google's own redrawn picture, which leaves out what a camera saves in a photo, such as where it was taken.
      // Pictures added to a page were already redrawn before they were uploaded.
      const size = small ? 800 : 1600;
      const p = (f.drive ? await drivePicture(token, f.drive, size) : null) ?? (f.first ? await drivePicture(token, f.first, size) : null) ?? (f.kind === "file" && WEB_PHOTO.test(f.mime) && f.drive ? await photoBytes(token, f.drive) : null);
      return p ? new NextResponse(p.body, { headers: { ...keep, "Content-Type": p.type } }) : none(404);
    }
    const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.drive!)}?alt=media&supportsAllDrives=true`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
    if (!r.ok || !r.body) return none(r.status === 404 ? 404 : 502);
    const pdf = f.mime === "application/pdf", size = r.headers.get("content-length");
    return new NextResponse(r.body, { headers: { ...keep, "Content-Type": pdf ? f.mime : "application/octet-stream", ...(size ? { "Content-Length": size } : {}),
      "Content-Disposition": `${pdf ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}` } });
  } catch { return none(502); }
}
