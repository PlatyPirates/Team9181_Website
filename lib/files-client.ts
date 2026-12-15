"use client";
// Browser side of file storage: uploads and view links. Uses Supabase Storage until
// NEXT_PUBLIC_S3_ENABLED=1, then asks the files-sign Edge Function for links to the NAS.
// Server code uses lib/files.ts.
import { createClient } from "@/utils/supabase/client";

const s3Enabled = process.env.NEXT_PUBLIC_S3_ENABLED === "1";
const OFFLINE = "File storage is offline right now, try again later.";

async function sign<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await createClient().functions.invoke("files-sign", { body });
  if (!error) return data as T;
  const res: unknown = error.context;
  const detail = res instanceof Response ? await res.json().catch(() => null) : null;
  throw new Error(detail?.error ?? OFFLINE);
}

/** Uploads a new file. Returns `{ error }` like Supabase's upload(), and never replaces an existing file. */
export async function uploadFile(
  bucket: string,
  path: string,
  file: Blob,
  opts: { contentType?: string } = {},
): Promise<{ error: { message: string } | null }> {
  const contentType = opts.contentType || file.type || "application/octet-stream";
  if (!s3Enabled) {
    const { error } = await createClient().storage.from(bucket).upload(path, file, { contentType });
    return { error };
  }
  let url: string;
  try {
    ({ url } = await sign<{ url: string }>({ op: "insert", bucket, path, contentType, size: file.size }));
  } catch (e) {
    return { error: { message: (e as Error).message } };
  }
  const res = await fetch(url, { method: "PUT", body: file, headers: { "Content-Type": contentType } }).catch(() => null);
  return { error: res?.ok ? null : { message: OFFLINE } };
}

const urlCache = new Map<string, { url: string; until: number }>();

/** View links by path, good for an hour and reused for 50 minutes. Files the member can't see are left out. */
export async function viewUrls(bucket: string, paths: string[]): Promise<Record<string, string>> {
  const now = Date.now();
  const unique = Array.from(new Set(paths.filter(Boolean)));
  const key = (p: string) => `${bucket}/${p}`;
  const need = unique.filter((p) => !((urlCache.get(key(p))?.until ?? 0) > now));
  if (need.length) {
    let urls: Record<string, string> = {};
    if (s3Enabled) {
      urls = await sign<{ urls: Record<string, string> }>({ op: "select", bucket, paths: need }).then((r) => r.urls, () => ({}));
    } else {
      const { data } = await createClient().storage.from(bucket).createSignedUrls(need, 3600);
      for (const d of data ?? []) if (d.path && d.signedUrl) urls[d.path] = d.signedUrl;
    }
    for (const [p, url] of Object.entries(urls)) urlCache.set(key(p), { url, until: now + 50 * 60 * 1000 });
  }
  return Object.fromEntries(unique.flatMap((p) => {
    const hit = urlCache.get(key(p));
    return hit && hit.until > now ? [[p, hit.url]] : [];
  }));
}
