// A file uploaded in Training, Grants & Sponsors, Purchases or Finances. It lives in Google Drive, and the team's account fetches it, so
// people don't need a Google account. The database decides who may open it.
import { NextResponse } from "next/server";
import { WEB_PHOTO, drivePicture, photoBytes } from "@/lib/docs-drive";
import { isUuid } from "@/lib/docs";
import { driveToken } from "@/lib/events-drive";
import { createClient } from "@/utils/supabase/server";

export const maxDuration = 60;
const none = (status: number) => new NextResponse(null, { status });

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) return none(404);
  const f = (await (await createClient()).rpc("app_file_get", { p_id: id })).data as { drive: string; mime: string; name: string } | null;
  if (!f) return none(404);
  const q = new URL(req.url).searchParams, download = q.has("download"), dest = req.headers.get("sec-fetch-dest");
  // Not kept long, because someone can lose access to a sponsor's files.
  const same = { "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff", Vary: "Sec-Fetch-Dest" };
  try {
    const token = await driveToken();
    // iPhone photos (HEIC) and the like: most browsers can't show them, so opening one gives Drive's picture of it, and so does ?picture.
    const odd = f.mime.startsWith("image/") && f.mime !== "image/svg+xml" && !WEB_PHOTO.test(f.mime);
    if (odd && !download && (dest === "document" || q.has("picture"))) {
      const p = await drivePicture(token, f.drive, 3000);
      if (p) return new NextResponse(p.body, { headers: { ...same, "Content-Type": p.type } });
    }
    if (dest === "image" && f.mime.startsWith("image/") && f.mime !== "image/svg+xml") {
      // Inside a page, a big photo or a kind browsers can't show comes as Drive's own smaller picture of it. Opening it gives the real file.
      const p = (WEB_PHOTO.test(f.mime) ? await photoBytes(token, f.drive) : null) ?? await drivePicture(token, f.drive, 1600);
      if (p) return new NextResponse(p.body, { headers: { ...same, "Content-Type": p.type } });
    }
    const range = req.headers.get("range"); // Videos are asked for in parts.
    const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.drive)}?alt=media&supportsAllDrives=true`, { headers: { Authorization: `Bearer ${token}`, ...(range ? { Range: range } : {}) }, cache: "no-store" });
    if (r.status === 416) return none(416);
    if (!r.ok || !r.body) return none(r.status === 404 ? 404 : 502);
    const pdf = f.mime === "application/pdf", video = /^(video|audio)\//.test(f.mime), show = !download && (pdf || video || f.mime.startsWith("image/")), part = r.headers.get("content-range"), size = r.headers.get("content-length");
    // Only pictures, videos and PDFs open in the tab. Anything else downloads, so an uploaded web page can't run as part of the portal.
    return new NextResponse(r.body, { status: r.status, headers: { ...same, "Content-Type": f.mime, "Accept-Ranges": "bytes", ...(part ? { "Content-Range": part } : {}), ...(size ? { "Content-Length": size } : {}), ...(pdf || video ? {} : { "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'" }),
      "Content-Disposition": `${show ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}` } });
  } catch { return none(502); }
}
