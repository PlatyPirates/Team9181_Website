import "server-only";
import { cookies } from "next/headers";
import { cacheLife, cacheTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { SEASONS, inWindow, isMonthDay, todayMonthDay, type Season } from "./portal-seasons";

export const SEASONS_TAG = "portal-seasons";
export const SEASON_COOKIE = "portal-season";

export type SeasonSetting = { key: string; enabled: boolean; start_md: string | null; end_md: string | null };

/** A season with the Lead's saved switch and dates applied. */
export type SeasonState = Season & { enabled: boolean; defaultStart: string; defaultEnd: string };

/**
 * Lead settings from portal_seasons (migration 0051). Cached and refreshed when
 * a Lead saves (updateTag), so the portal layout doesn't hit the database on
 * every page. Before the migration runs, every season counts as on.
 */
async function getSeasonSettings(): Promise<SeasonSetting[]> {
  "use cache";
  cacheTag(SEASONS_TAG);
  cacheLife("hours");

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return [];
  try {
    const sb = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await sb.from("portal_seasons").select("key, enabled, start_md, end_md");
    if (error || !data) return [];
    return data as SeasonSetting[];
  } catch {
    return [];
  }
}

/** Every season in code, with the Lead's on/off switch and date window applied. */
export async function getSeasons(): Promise<SeasonState[]> {
  const rows = new Map((await getSeasonSettings()).map((r) => [r.key, r]));
  return SEASONS.map((s) => {
    const r = rows.get(s.key);
    return {
      ...s,
      defaultStart: s.start,
      defaultEnd: s.end,
      start: r?.start_md && isMonthDay(r.start_md) ? r.start_md : s.start,
      end: r?.end_md && isMonthDay(r.end_md) ? r.end_md : s.end,
      enabled: r ? r.enabled : true,
    };
  });
}

/** The season members can switch on today, if any (enabled by Leads and inside its window). */
export async function getAvailableSeason(): Promise<SeasonState | null> {
  const today = todayMonthDay();
  return (await getSeasons()).find((s) => s.enabled && inWindow(today, s.start, s.end)) ?? null;
}

/** Which season theme this member turned on (cookie), or null. */
export async function getSeasonChoice(): Promise<string | null> {
  const v = (await cookies()).get(SEASON_COOKIE)?.value;
  return v && v !== "off" ? v : null;
}
