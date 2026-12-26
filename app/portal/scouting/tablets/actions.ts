"use server";
import { updateTag } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { requireMember } from "@/lib/auth";
import { SCOUT_ICON_TAG } from "@/lib/scouting-icon";

/** The picture itself goes straight to Supabase. This only makes /scout stop using its saved copy of the old one. */
export async function iconChanged(): Promise<void> {
  await requireMember("/portal/scouting/tablets");
  const { data } = await (await createClient()).rpc("sct_can", { want: "tablets" });
  if (data) updateTag(SCOUT_ICON_TAG);
}
