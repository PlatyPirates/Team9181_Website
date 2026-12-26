"use server";
// Approving and publishing for the public season pages. The database checks the Website permission; these run here so that
// the copies in Drive are made and the public pages are refreshed right away.
import { updateTag } from "next/cache";
import { requireMember } from "@/lib/auth";
import { isUuid } from "@/lib/docs";
import { driveToken } from "@/lib/events-drive";
import { syncSiteCopies } from "@/lib/site-copies";
import { SITE_TAG } from "@/lib/site-seasons";
import { createAdminClient } from "@/utils/supabase/admin";
import { createClient } from "@/utils/supabase/server";

export type SiteResult = { error?: string; /** Saved, but something about the copies needs a look. */ note?: string };

async function run(fn: string, args: Record<string, unknown>): Promise<SiteResult> {
  await requireMember("/portal/documentation");
  const { error } = await (await createClient()).rpc(fn, args);
  if (error) return { error: error.message };
  let note: string | undefined;
  try {
    const r = await syncSiteCopies(createAdminClient(), await driveToken(), Date.now() + 20_000);
    note = r.error ?? (r.left ? "The rest of the copies for visitors are made in the background, which can take up to an hour." : undefined);
  } catch (e) { note = `Saved, but the copies for visitors aren't made yet: ${e instanceof Error ? e.message : "Google Drive didn't answer."}`; }
  updateTag(SITE_TAG);
  return note ? { note } : {};
}

export async function approve(ids: string[], on: boolean, release: boolean): Promise<SiteResult> {
  if (!Array.isArray(ids) || !ids.length || ids.length > 500 || !ids.every(isUuid)) return { error: "Pick 500 or fewer." };
  return run("doc_site", { p_ids: ids, p_on: !!on, p_release: !!release });
}
export async function publishSeason(year: number, on: boolean, release: boolean): Promise<SiteResult> {
  return run("site_publish", { p_year: Number(year), p_on: !!on, p_release: !!release });
}
export async function retryCopies(): Promise<SiteResult> { return run("site_copy_retry", {}); }
