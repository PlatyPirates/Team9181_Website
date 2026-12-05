"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { requireMember } from "@/lib/auth";
import { requestOrigin } from "@/lib/site-origin";

export interface EmailChangeState { ok?: string; error?: string }

const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Start a sign-in email change. Supabase emails a confirmation link; nothing changes until it's clicked. */
export async function changeEmail(_prev: EmailChangeState, fd: FormData): Promise<EmailChangeState> {
  const me = await requireMember("/portal/profile");
  const email = String(fd.get("new_email") ?? "").trim().toLowerCase();
  if (!emailRe.test(email)) return { error: "That doesn't look like an email address." };
  if (email === me.email.toLowerCase()) return { error: "That's already your sign-in email." };

  const sb = await createClient();
  const { error } = await sb.auth.updateUser(
    { email },
    { emailRedirectTo: `${await requestOrigin()}/portal/auth/email-changed` },
  );
  if (error) {
    if (/already|registered|exists/i.test(error.message)) return { error: "Another account already uses that email." };
    if (/rate|too many|security purposes/i.test(error.message)) return { error: "Too many tries. Wait a minute and try again." };
    return { error: error.message };
  }
  revalidatePath("/portal/profile");
  return { ok: `Check ${email} for a confirmation link. You may also get one at your current address: click both to finish.` };
}
