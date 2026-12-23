import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { GIFT_SPONSORS_TAG } from "@/lib/gift-sponsors";

/**
 * Names of members whose gifts reached the sponsor amount, who asked to be listed,
 * and whom a Lead published. Cached and refreshed when a Lead or the person changes it.
 * Returns [] if the migration (0056) isn't run yet, so the section just hides.
 */
export async function getGiftSponsors(): Promise<string[]> {
  "use cache";
  cacheTag(GIFT_SPONSORS_TAG);
  cacheLife("hours");

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return [];
  try {
    const sb = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await sb.rpc("public_gift_sponsors");
    if (error || !data) return [];
    return (data as { name: string }[]).map((r) => r.name);
  } catch {
    return [];
  }
}
