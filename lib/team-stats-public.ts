import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { TEAM_STATS_TAG, isTeamStatKey, type TeamStatKey } from "@/lib/team-stats";

/**
 * The member counts the public home page may show (only the ones a Lead marked
 * public on Crew Roster, override if set, else the live count). Cached and
 * refreshed when a Lead saves the tiles or changes someone's role or status.
 * Returns {} if the migration (0013) isn't run yet, so the stat just hides.
 */
export async function getPublicTeamStats(): Promise<Partial<Record<TeamStatKey, number>>> {
  "use cache";
  cacheTag(TEAM_STATS_TAG);
  cacheLife("hours");

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return {};
  try {
    const sb = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await sb.rpc("public_team_stats");
    if (error || !data) return {};
    const out: Partial<Record<TeamStatKey, number>> = {};
    for (const row of data as { key: string; value: number }[]) {
      if (isTeamStatKey(row.key)) out[row.key] = row.value;
    }
    return out;
  } catch {
    return {};
  }
}
