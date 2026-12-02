"use server";
import { revalidatePath, updateTag } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { requireLead } from "@/lib/auth";
import { TEAM_STATS_TAG, isTeamStatKey } from "@/lib/team-stats";

export interface StatFormState { ok?: boolean; error?: string; savedAt?: number }

/** Save one member-count tile: its override (blank = use the live count) and whether the website shows it. */
export async function saveTeamStat(_prev: StatFormState, fd: FormData): Promise<StatFormState> {
  const me = await requireLead("/portal/roster");
  const key = String(fd.get("key") ?? "");
  if (!isTeamStatKey(key)) return { error: "Unknown stat." };

  const raw = String(fd.get("override") ?? "").trim();
  let override: number | null = null;
  if (raw) {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0 || n > 9999) return { error: "The override must be a whole number from 0 to 9999, or blank." };
    override = n;
  }
  const show_public = fd.get("show_public") === "on";

  const sb = await createClient();
  const { error } = await sb
    .from("team_stats")
    .update({ override, show_public, updated_at: new Date().toISOString(), updated_by: me.id })
    .eq("key", key);
  if (error) return { error: error.message };

  updateTag(TEAM_STATS_TAG);
  revalidatePath("/portal/roster");
  return { ok: true, savedAt: Date.now() };
}
