"use client";
// Pictures on poll answers. They're kept in Google Drive like other uploads (lib/app-files.ts), under pics/<poll>/.
import { useEffect, useState } from "react";
import { uploadAppFile } from "@/lib/app-files-client";
import { viewUrls } from "@/lib/files-client";
import { shrinkPhoto } from "@/lib/receipt-photo";
import { createClient } from "@/utils/supabase/client";

/** Shrinks a picture and sends it up. Gives back its path. */
export async function addPollPic(poll: string, file: File): Promise<string> {
  const f = await shrinkPhoto(file, 300);
  if (!/^image\/(jpeg|png|webp)$/.test(f.type)) throw new Error(`"${file.name}" can't be used. Pick a JPG, PNG or WebP picture.`);
  const path = `pics/${poll}/${crypto.randomUUID()}-${f.name.replace(/[^\w.-]+/g, "_").slice(-60)}`;
  const { error } = await uploadAppFile("polls", path, f);
  if (error) throw new Error(error);
  return path;
}

const known = new Map<string, string>();
/** `token`: a paired TV has no account, so the website checks its token and hands over the picture itself. */
async function look(paths: string[], token: string | null): Promise<Record<string, string>> {
  const need = paths.filter((p) => !known.has(p));
  if (need.length && token) {
    await Promise.all(need.map(async (path) => {
      const r = await fetch("/api/dashboard/poll-pic", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, path }) }).catch(() => null);
      if (r?.ok) known.set(path, URL.createObjectURL(await r.blob()));
    }));
  } else if (need.length) {
    const { data } = await createClient().rpc("app_file_ids", { p_bucket: "polls", p_paths: need });
    for (const f of (data ?? []) as { path: string; id: string }[]) known.set(f.path, `/api/files/${f.id}`);
  }
  const got = Object.fromEntries(paths.flatMap((p) => (known.has(p) ? [[p, known.get(p)!]] : [])));
  // Not in Drive yet. Those links run out, so viewUrls keeps them, not this.
  const rest = token ? [] : paths.filter((p) => !got[p]);
  return rest.length ? { ...await viewUrls("polls", rest), ...got } : got;
}

/** Where to look at these pictures, by path. Empty until it's known. */
export function usePics(paths: (string | null | undefined)[], token: string | null = null): Record<string, string> {
  const key = Array.from(new Set(paths.filter(Boolean))).sort().join("\n"), [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!key) return;
    let live = true;
    look(key.split("\n"), token).then((u) => { if (live) setUrls(u); }).catch(() => {});
    return () => { live = false; };
  }, [key, token]);
  return urls;
}
