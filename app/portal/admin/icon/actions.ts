"use server";
import { updateTag } from "next/cache";
import { requireLead } from "@/lib/auth";
import { SITE_ICON_TAG } from "@/lib/site-icon";

/** The picture itself goes straight to Supabase. This makes the pages stop using their saved copy of the old one. */
export async function siteIconChanged(): Promise<void> {
  await requireLead("/portal/settings/apps?app=website");
  updateTag(SITE_ICON_TAG);
}
