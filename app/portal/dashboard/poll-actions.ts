"use server";
import { requireMember } from "@/lib/auth";
import { dropAppFiles } from "@/lib/app-files";
import { isUuid } from "@/lib/docs";
import { list, remove } from "@/lib/files";
import { createAdminClient } from "@/utils/supabase/admin";

/** Throws out the pictures of a poll a Lead just deleted. Does nothing while the poll is still there. */
export async function dropPollPics(poll: string): Promise<void> {
  const me = await requireMember();
  if (me.role !== "lead" || !isUuid(poll)) return;
  const admin = createAdminClient();
  const { data, error } = await admin.from("dash_polls").select("id").eq("id", poll).maybeSingle();
  if (data || error) return;
  try {
    await dropAppFiles("polls", `pics/${poll}`);
    const left = await list(admin, "polls", `pics/${poll}`);
    if (left.length) await remove(admin, "polls", left.map((n) => `pics/${poll}/${n}`));
  } catch (e) { console.error("A deleted poll's pictures are still stored:", e); }
}
