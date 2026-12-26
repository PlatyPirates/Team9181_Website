"use client";
import { finishAppFile, startAppFile } from "@/lib/app-files-actions";
import { putFile } from "@/lib/drive-upload";
import { fileType } from "@/lib/receipt-photo";
import { uploadFile, viewUrls } from "@/lib/files-client";
import { createClient } from "@/utils/supabase/client";
import type { AppBucket } from "@/lib/app-files";

/** Uploads a file for Training, Grants & Sponsors, Purchases or Finances, as it is. It goes straight to Google Drive. `url` shows it right away when it's in Drive. */
export async function uploadAppFile(bucket: AppBucket, path: string, file: File, onPct?: (n: number) => void): Promise<{ url?: string; error?: string }> {
  const mime = fileType(file);
  try {
    const s = await startAppFile(bucket, path, mime, file.size);
    if (s.error) return { error: s.error };
    if (s.url) return await finishAppFile(bucket, path, await putFile(s.url, file.type ? file : new File([file], file.name, { type: mime }), onPct));
    const { error } = await uploadFile(bucket, path, file, { contentType: mime });
    return error ? { error: error.message } : {};
  } catch (e) { return { error: e instanceof Error ? e.message : "The upload didn't finish. Try again." }; }
}

/** Where to look at one file, asked for when someone opens it. */
export async function appFileUrl(bucket: string, path: string): Promise<string | null> {
  const { data } = await createClient().rpc("app_file_ids", { p_bucket: bucket, p_paths: [path] });
  const f = (data as { id: string }[] | null)?.[0];
  return f ? `/api/files/${f.id}` : (await viewUrls(bucket, [path]))[path] ?? null;
}
