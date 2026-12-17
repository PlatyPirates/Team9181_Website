"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { requireMember } from "@/lib/auth";
import { INQUIRY_PREFILL_COLS, applyPrefill, buildPrefill, onlyMissing, type PrefillInquiry } from "@/lib/recruit-prefill";

/** The member's own linked Join Us form (forms are Lead-only in RLS, so read with the service role). */
async function myInquiry(id: string, userId: string) {
  const { data } = await createAdminClient()
    .from("recruiting_inquiries")
    .select(INQUIRY_PREFILL_COLS)
    .eq("id", id)
    .eq("account_id", userId)
    .is("prefill_state", null)
    .maybeSingle();
  return data as PrefillInquiry | null;
}

async function mark(id: string, state: "used" | "dismissed") {
  await createAdminClient()
    .from("recruiting_inquiries")
    .update({ prefill_state: state, prefill_at: new Date().toISOString() })
    .eq("id", id);
}

/** Member: fill the empty parts of my profile from my interest form. */
export async function applyInterestForm(fd: FormData): Promise<void> {
  const me = await requireMember("/portal/profile");
  const id = String(fd.get("id") ?? "");
  const inq = await myInquiry(id, me.id);
  if (!inq) return;
  // Written with the member's own session so History shows they did it.
  const sb = await createClient();
  const plan = await onlyMissing(sb, me.id, buildPrefill(inq, me.role, me.email));
  const err = await applyPrefill(sb, me.id, plan);
  if (err) {
    console.error("[profile] interest-form prefill failed", err);
    return;
  }
  await mark(id, "used");
  revalidatePath("/portal/profile");
  revalidatePath("/portal/roster");
}

/** Member: don't use my interest form. */
export async function dismissInterestForm(fd: FormData): Promise<void> {
  const me = await requireMember("/portal/profile");
  const id = String(fd.get("id") ?? "");
  if (!(await myInquiry(id, me.id))) return;
  await mark(id, "dismissed");
  revalidatePath("/portal/profile");
}
