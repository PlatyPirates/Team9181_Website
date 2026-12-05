"use server";
import { createClient } from "@/utils/supabase/server";
import { requestOrigin } from "@/lib/site-origin";

export interface ForgotState { ok?: boolean; error?: string }

export async function forgotAction(_prev: ForgotState, formData: FormData): Promise<ForgotState> {
  const identifier = String(formData.get("identifier") ?? "").trim();
  if (!identifier) return { error: "Enter your username or email." };
  const sb = await createClient();
  const { data: email } = await sb.rpc("email_for_login", { identifier });
  // Don't leak whether the account exists — always say "check your email".
  if (!email) return { ok: true };
  // The email links to /portal/auth/reset, which signs them in and opens the new-password form.
  await sb.auth.resetPasswordForEmail(email, { redirectTo: `${await requestOrigin()}/portal/auth/reset` });
  return { ok: true };
}
