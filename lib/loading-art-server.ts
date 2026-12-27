import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { DEFAULT_LOADING, type LoadingSetting } from "@/lib/loading-art";

export const LOADING_TAG = "portal-loading";

/** Kept between visits and refreshed when a Lead saves, so the loading screen never waits for the database. */
export async function getLoadingSetting(): Promise<LoadingSetting> {
  "use cache";
  cacheTag(LOADING_TAG);
  cacheLife("hours");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return DEFAULT_LOADING;
  try {
    const sb = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data } = await sb.from("portal_loading").select("path, size, sway").maybeSingle();
    return (data as LoadingSetting | null) ?? DEFAULT_LOADING;
  } catch {
    return DEFAULT_LOADING;
  }
}
