import { drivePicture, photoBytes } from "@/lib/docs-drive";
import { driveToken } from "@/lib/events-drive";
import { createAdminClient } from "@/utils/supabase/admin";
import type { PollData, TvLoaded } from "@/lib/dashboard";

/** A poll answer's picture for a paired TV, which has no account. Only pictures on a poll that TV is showing right now. */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { token?: unknown; path?: unknown } | null;
  if (typeof b?.token !== "string" || typeof b.path !== "string") return new Response(null, { status: 400 });
  const admin = createAdminClient(), path = b.path;
  const { data } = await admin.rpc("dash_tv", { p_token: b.token, p_keys: ["polls"] });
  const polls = ((data as TvLoaded | null)?.data?.polls ?? []) as PollData[];
  if (!polls.some((p) => p.x?.some((x) => x.img === path))) return new Response(null, { status: 404 });
  const send = (body: BodyInit, type: string) => new Response(body, { headers: { "Content-Type": type, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  try {
    const { data: f } = await admin.from("app_files").select("drive_id").eq("bucket", "polls").eq("path", path).maybeSingle();
    if (f) {
      const token = await driveToken(), p = (await photoBytes(token, f.drive_id as string)) ?? await drivePicture(token, f.drive_id as string, 1600);
      return p ? send(p.body, p.type) : new Response(null, { status: 502 });
    }
    const { data: blob } = await admin.storage.from("polls").download(path);
    return blob ? send(blob, blob.type) : new Response(null, { status: 404 });
  } catch { return new Response(null, { status: 502 }); }
}
