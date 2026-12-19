import "server-only";
import { cookies } from "next/headers";
import { cacheLife, cacheTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { SEASONS, inWindow, isMonthDay, todayMonthDay, type Season } from "./portal-seasons";

export const SEASONS_TAG = "portal-seasons";
export const SEASON_COOKIE = "portal-season";

export type SeasonSetting = {
  key: string;
  enabled: boolean;
  public_enabled?: boolean; // migration 0054
  start_md: string | null;
  end_md: string | null;
};

/** A season with the Lead's saved switch and dates applied. */
export type SeasonState = Season & { enabled: boolean; publicEnabled: boolean; defaultStart: string; defaultEnd: string };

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
    const full = await sb.from("portal_seasons").select("key, enabled, public_enabled, start_md, end_md");
    if (!full.error && full.data) return full.data as SeasonSetting[];
    // Before migration 0054 there's no public_enabled column: keep the portal settings working.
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
      publicEnabled: r?.public_enabled ?? false,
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

/** What the public website needs to show a season: plain data, checked against today's date in the browser. */
export type PublicSeason = { key: string; label: string; icon: string; start: string; end: string };

/**
 * Seasons Leads switched on for the public website. The public pages are static,
 * so the date check happens in the browser (see components/SiteFestive.tsx);
 * this list only changes when a Lead saves (updateTag).
 */
export async function getPublicSeasons(): Promise<PublicSeason[]> {
  return (await getSeasons())
    .filter((s) => s.publicEnabled && s.decor)
    .map((s) => ({ key: s.key, label: s.label, icon: s.icon, start: s.start, end: s.end }));
}
