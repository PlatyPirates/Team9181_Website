"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { requestOrigin } from "@/lib/site-origin";

/** notice: why a correct sign-in didn't go through (or that a confirmation email was re-sent). */
export type LoginNotice = "pending" | "disabled" | "unconfirmed" | "resent";
export interface LoginState { error?: string; notice?: LoginNotice }

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const identifier = String(formData.get("identifier") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const next = String(formData.get("next") ?? "/portal");
  const resend = formData.get("intent") === "resend";
  if (!identifier || (!password && !resend)) return { error: "Enter your username or email and password." };

  const sb = await createClient();
  // Resolve to an email, whether they typed a username or an email.
  const { data: emailData, error: lookupErr } = await sb.rpc("email_for_login", { identifier });
  if (lookupErr) return { error: "Could not reach the server. Try again." };
  const email: string | null = emailData ?? null;
  if (!email) return { error: "No account found with that username or email." };

  if (resend) {
    const { error } = await sb.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: `${await requestOrigin()}/portal/auth/confirm` },
    });
    if (error) return { error: "Couldn't send the email just now. Wait a minute and try again.", notice: "unconfirmed" };
    return { notice: "resent" };
  }

  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) {
    if (error.code === "email_not_confirmed") return { notice: "unconfirmed" };
    return { error: "Wrong password." };
  }

  // Only active accounts get in. Tell everyone else why, and don't leave them signed in.
  const { data: profile } = await sb.from("profiles").select("status").eq("id", data.user.id).maybeSingle();
  if (profile?.status === "pending" || profile?.status === "disabled") {
    await sb.auth.signOut();
    return { notice: profile.status };
  }

  redirect(next.startsWith("/portal") ? next : "/portal");
}
