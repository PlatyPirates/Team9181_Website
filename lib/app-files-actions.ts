"use server";
import { headers } from "next/headers";
import { requireMember } from "@/lib/auth";
import { appFileDir, appRoots, type AppBucket } from "@/lib/app-files";
import { drive, driveRow, driveToken, startUpload } from "@/lib/events-drive";
import { s3Enabled } from "@/lib/files";
import { createAdminClient } from "@/utils/supabase/admin";
import { createClient } from "@/utils/supabase/server";

// An upload in Training, Grants & Sponsors, Purchases or Finances: the server asks Google for an address, the browser sends the file there,
// and the server writes down which file it became. See lib/app-files.ts.

const check = async (bucket: string, path: string, mime: string, size: number): Promise<string | null> => {
  const { data, error } = await (await createClient()).rpc("app_file_check", { p_bucket: bucket, p_path: path, p_mime: mime, p_size: Math.round(size) });
  return error ? error.message : (data as string | null);
};

/** Where to send the file. `supabase` = Google Drive can't take it now, so it goes to Supabase and is moved over later. */
export async function startAppFile(bucket: AppBucket, path: string, mime: string, size: number): Promise<{ url?: string; supabase?: boolean; error?: string }> {
  await requireMember();
  const wrong = await check(bucket, path, mime, size);
  if (wrong) return { error: wrong };
  if (s3Enabled()) return { supabase: true };
  // Supabase only takes small files.
  const wait = () => size > (bucket === "training" ? 50 : 25) * 1024 ** 2 ? { error: "Google Drive can't be reached, and this file is too big to hold until it's back. Try again later." } : { supabase: true };
  if (!(await driveRow())?.refresh_token_enc) return wait();
  try {
    const admin = createAdminClient(), h = await headers(), origin = h.get("origin") ?? `https://${h.get("x-forwarded-host") ?? h.get("host")}`;
    const { dir, name } = await appFileDir(admin, await driveToken(), bucket, path, await appRoots(admin));
    return { url: await startUpload(dir, name, mime, size, origin) };
  } catch (e) {
    console.error("Drive upload couldn't start, using Supabase:", e);
    return wait();
  }
}

/** Only a file that was just put in that folder and that nothing uses yet, so this can't be used to look at other files. */
export async function finishAppFile(bucket: AppBucket, path: string, driveId: string): Promise<{ url?: string; error?: string }> {
  const me = await requireMember(), bad = { error: "That upload can't be used. Try adding it again." };
  if (!/^[\w-]{5,200}$/.test(driveId)) return bad;
  try {
    const admin = createAdminClient(), token = await driveToken();
    const [to, f] = await Promise.all([appFileDir(admin, token, bucket, path, await appRoots(admin)), drive<{ name: string; mimeType: string; size?: string; parents?: string[]; createdTime?: string; trashed?: boolean }>(token, "GET", `/files/${driveId}?fields=name,mimeType,size,parents,createdTime,trashed`)]);
    if (f.trashed || !f.parents?.includes(to.dir) || Date.parse(f.createdTime ?? "") < Date.now() - 86_400_000) return bad;
    const wrong = await check(bucket, path, f.mimeType, Number(f.size) || 0);
    if (wrong) return { error: wrong };
    const { data, error } = await admin.from("app_files").insert({ bucket, path, grp: to.grp, drive_id: driveId, name: f.name.slice(0, 300), mime: f.mimeType, size: Number(f.size) || null, root: to.root, dir: to.dir, created_by: me.id }).select("id").single();
    return error ? bad : { url: `/api/files/${data.id as string}` };
  } catch (e) { return { error: e instanceof Error ? e.message : "The upload didn't finish." }; }
}
