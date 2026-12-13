import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";

export const PUBLIC_CACHE_TAG = "cal-public-cache";
export const PUBLIC_CACHE_DEFAULT = 300;
export const PUBLIC_CACHE_CHOICES = [60, 120, 300, 600, 900, 1800, 3600] as const;

/**
 * Seconds the CDN may keep the public calendar data (calendar_settings.public_cache_seconds,
 * migration 0034). Cached on the server; a Lead's save refreshes it. 300 until 0034 is run.
 */
export async function publicCacheSeconds(): Promise<number> {
  "use cache";
  cacheTag(PUBLIC_CACHE_TAG);
  cacheLife("days");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return PUBLIC_CACHE_DEFAULT;
  try {
    const sb = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await sb.from("calendar_settings").select("public_cache_seconds").maybeSingle();
    const n = Number(data?.public_cache_seconds);
    return error || !Number.isFinite(n) || n < 30 ? PUBLIC_CACHE_DEFAULT : Math.min(n, 3600);
  } catch {
    return PUBLIC_CACHE_DEFAULT;
  }
}

export const publicCacheHeader = (s: number) => `public, s-maxage=${s}, stale-while-revalidate=${s * 2}`;
