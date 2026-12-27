"use server";
import { updateTag } from "next/cache";
import { requireLead } from "@/lib/auth";
import { createClient } from "@/utils/supabase/server";
import { LOADING_BUCKET, LOADING_PATH, LOADING_SIZES, type LoadingSetting } from "@/lib/loading-art";
import { LOADING_TAG } from "@/lib/loading-art-server";

/** Save what the loading screen shows (migration 0100). The browser has already uploaded the file. */
export async function saveLoadingArt(s: LoadingSetting): Promise<{ error?: string }> {
  const me = await requireLead("/portal/settings/apps?app=website");
  if (s.path !== null && !LOADING_PATH.test(s.path)) return { error: "That file can't be used." };
  if (!LOADING_SIZES.some((x) => x.key === s.size)) return { error: "Pick a size." };
  const sb = await createClient();
  const { data: old } = await sb.from("portal_loading").select("path").maybeSingle();
  const { error } = await sb.from("portal_loading").upsert({ id: true, path: s.path, size: s.size, sway: !!s.sway, updated_at: new Date().toISOString(), updated_by: me.id });
  if (error) return { error: error.message };
  // The picture it replaces isn't used anywhere else.
  if (old?.path && old.path !== s.path) await sb.storage.from(LOADING_BUCKET).remove([old.path as string]);
  updateTag(LOADING_TAG);
  return {};
}
