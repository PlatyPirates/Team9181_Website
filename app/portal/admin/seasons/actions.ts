"use server";
import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { requireLead } from "@/lib/auth";
import { createClient } from "@/utils/supabase/server";
import { findSeason, isMonthDay } from "@/lib/portal-seasons";
import { SEASONS_TAG } from "@/lib/portal-seasons-server";

const PATH = "/portal/admin/seasons";
// The same form is in the Settings app, which gets its answer back there.
const backTo = (fd: FormData) => (fd.get("back") === "settings" ? "/portal/settings/apps?app=website&" : `${PATH}?`);

const md = (fd: FormData, prefix: string) => {
  const m = String(fd.get(`${prefix}_month`) ?? "").padStart(2, "0");
  const d = String(fd.get(`${prefix}_day`) ?? "").padStart(2, "0");
  return `${m}-${d}`;
};

/** Save one season's switch and date window (portal_seasons, migration 0051). */
export async function saveSeasonForm(formData: FormData): Promise<void> {
  const lead = await requireLead(PATH);
  const back = backTo(formData);
  const season = findSeason(String(formData.get("key") ?? ""));
  if (!season) redirect(`${back}error=${encodeURIComponent("Unknown season.")}`);
  const start = md(formData, "start");
  const end = md(formData, "end");
  if (!isMonthDay(start) || !isMonthDay(end)) {
    redirect(`${back}key=${season.key}&error=${encodeURIComponent("Pick a real start and end date.")}`);
  }
  const sb = await createClient();
  const { error } = await sb.from("portal_seasons").upsert({
    key: season.key,
    enabled: formData.get("enabled") === "on",
    public_enabled: formData.get("public_enabled") === "on", // migration 0054
    // Store null when it matches the code default, so a later change in code still applies.
    start_md: start === season.start ? null : start,
    end_md: end === season.end ? null : end,
    updated_at: new Date().toISOString(),
    updated_by: lead.id,
  });
  updateTag(SEASONS_TAG);
  revalidatePath("/portal", "layout");
  revalidatePath("/", "layout"); // the public website shows it too when switched on there
  redirect(`${back}key=${season.key}&${error ? `error=${encodeURIComponent(error.message)}` : "done=saved"}`);
}
