import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { SPONSOR_LEVELS_TAG } from "@/lib/sponsor-tiers";

/**
 * Whether the Admiral level is in use (Grants & Sponsors > Settings > Sponsor levels).
 * Cached and refreshed when the setting is saved. Hidden is the default, also when the
 * migration (0121) isn't run yet.
 */
export async function getShowAdmiral(): Promise<boolean> {
  "use cache";
  cacheTag(SPONSOR_LEVELS_TAG);
  cacheLife("hours");

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return false;
  try {
    const sb = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await sb.rpc("public_show_admiral");
    return !error && data === true;
  } catch {
    return false;
  }
}
