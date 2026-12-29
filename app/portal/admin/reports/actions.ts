"use server";
import { updateTag } from "next/cache";
import { requireLead } from "@/lib/auth";
import { createClient } from "@/utils/supabase/server";
import { REPORTS_TAG } from "@/lib/reports-server";

/** Lets people who aren't signed in send reports, or stops them (migration 0118). */
export async function savePublicReports(on: boolean): Promise<{ error?: string }> {
  const me = await requireLead("/portal/settings/apps?app=website");
  const sb = await createClient();
  const { data, error } = await sb.from("rep_settings").update({ public_on: on === true, updated_at: new Date().toISOString(), updated_by: me.id }).eq("id", true).select("public_on");
  if (error || !data?.length) return { error: "Couldn't save. Has 0118_reports.sql been run?" };
  updateTag(REPORTS_TAG);
  return {};
}
