import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { createClient as asMember } from "@/utils/supabase/server";
import { SITE_TAG, type SeasonCard, type SeasonData, type SitePage } from "@/lib/site-seasons";

// Public reads, as a visitor who isn't signed in. Kept for up to five minutes, and refreshed right away when someone
// publishes or approves something. They give nothing until migration 0091 is run, so the pages stay hidden.
// Without this, a new deploy can reuse the database's answer from the build before it, and a published season is missing.
const fresh: typeof fetch = (url, o) => fetch(url, { ...o, cache: "no-store" });
// When the database can't be reached, a season that was up stays up as it was, instead of turning into "not found".
async function ask<T>(fn: string, args: Record<string, unknown>, none: T, must = false): Promise<T> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return none;
  try {
    const { data, error } = await createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: fresh } }).rpc(fn, args);
    if (!error) { cacheLife(keep); return data == null ? none : (data as T); }
    if (error.code === "PGRST202") { cacheLife(keep); return none; }  // 0091 isn't run yet
  } catch { /* the network */ }
  if (must && process.env.NEXT_PHASE !== "phase-production-build") throw new Error("The season pages can't be loaded right now.");
  cacheLife({ stale: 30, revalidate: 10, expire: 86_400 });
  return none;
}
const keep = { stale: 300, revalidate: 300, expire: 86_400 };

export async function liveSeasons(): Promise<SeasonCard[]> {
  "use cache";
  cacheTag(SITE_TAG);
  return ask<SeasonCard[]>("site_list", {}, []);
}
export async function season(year: number): Promise<SeasonData | null> {
  "use cache";
  cacheTag(SITE_TAG);
  return ask<SeasonData | null>("site_season", { p_year: year }, null, true);
}
/** Log entries with their words, or the one page with this code. */
export async function sitePages(year: number, code: string | null = null): Promise<SitePage[]> {
  "use cache";
  cacheTag(SITE_TAG);
  return ask<SitePage[]>("site_pages", { p_year: year, p_code: code }, [], true);
}

// Previews, as the member who is looking. The database gives null to anyone without the Website permission.
export async function previewSeason(year: number): Promise<SeasonData | null> {
  return (await (await asMember()).rpc("site_season", { p_year: year, p_preview: true })).data as SeasonData | null;
}
export async function previewPages(year: number): Promise<SitePage[]> {
  return ((await (await asMember()).rpc("site_pages", { p_year: year, p_preview: true })).data ?? []) as SitePage[];
}
export async function previewPage(code: string): Promise<(SitePage & { year: number | null; approved: boolean }) | null> {
  return (await (await asMember()).rpc("site_draft_page", { p_code: code })).data as (SitePage & { year: number | null; approved: boolean }) | null;
}
