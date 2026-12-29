"use server";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { requestOrigin } from "@/lib/site-origin";
import { createAdminClient } from "@/utils/supabase/admin";
import { notifyAccountLocked } from "@/lib/recruiting-server";

// 15 wrong passwords in a row locks the account for 15 minutes.
const MAX_TRIES = 15;
const LOCK_MINUTES = 15;
const BAD_LOGIN = "Wrong username or password.";

function lockedMessage(until: Date) {
  const mins = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 60000));
  return `Too many wrong passwords, so this account is locked for now. Try again in ${mins} minute${mins === 1 ? "" : "s"}, or use Forgot password.`;
}

/** notice: why a correct sign-in didn't go through (or that a confirmation email was re-sent). */
export type LoginNotice = "pending" | "disabled" | "declined" | "unconfirmed" | "resent";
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
  // Same message whether the account exists or not, so the form can't be used to find usernames.
  if (!email) return { error: BAD_LOGIN };

  if (resend) {
    const { error } = await sb.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: `${await requestOrigin()}/portal/auth/confirm` },
    });
    if (error) return { error: "Couldn't send the email just now. Wait a minute and try again.", notice: "unconfirmed" };
    return { notice: "resent" };
  }

  // Lockout check (service role: the attempts table is server-only).
  const admin = createAdminClient();
  const { data: who } = await admin.from("profiles").select("id, username, full_name").eq("email", email).maybeSingle();
  if (who) {
    const { data: att } = await admin.from("login_attempts").select("locked_until").eq("user_id", who.id).maybeSingle();
    const until = att?.locked_until ? new Date(att.locked_until as string) : null;
    if (until && until.getTime() > Date.now()) return { error: lockedMessage(until) };
  }

  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) {
    if (error.code === "email_not_confirmed") return { notice: "unconfirmed" };
    if (who && (error.code === "invalid_credentials" || /invalid login credentials/i.test(error.message))) {
      const { data: rec } = await admin.rpc("record_failed_login", { uid: who.id, max_tries: MAX_TRIES, lock_minutes: LOCK_MINUTES });
      const row = (Array.isArray(rec) ? rec[0] : rec) as { locked_until: string | null; recent_locks: number } | null;
      if (row?.locked_until) {
        // Tell the Leads when the same account gets locked again within a day.
        if (row.recent_locks >= 2) {
          const info = { username: who.username as string, full_name: who.full_name as string, email, locks: row.recent_locks, minutes: LOCK_MINUTES };
          after(() => notifyAccountLocked(info));
        }
        return { error: lockedMessage(new Date(row.locked_until)) };
      }
    }
    return { error: BAD_LOGIN };
  }
  await admin.rpc("clear_failed_logins", { uid: data.user.id });

  // Only active accounts get in. Tell everyone else why, and don't leave them signed in.
  const { data: profile } = await sb.from("profiles").select("status").eq("id", data.user.id).maybeSingle();
  if (profile?.status === "pending" || profile?.status === "disabled" || profile?.status === "declined") {
    await sb.auth.signOut();
    return { notice: profile.status };
  }

  // Members who chose it land on their dashboard. Any other link they were heading to still wins.
  if (next === "/portal") {
    const { data: dash } = await sb.from("dash_prefs").select("open_first").eq("user_id", data.user.id).maybeSingle();
    if (dash?.open_first === "dash") redirect("/portal/dashboard");
  }
  redirect(next.startsWith("/portal") || next === "/scout" || next.startsWith("/scout?") || next === "/pit" || next === "/pit-crew" || next.startsWith("/pit-crew?") || next === "/calendar-app" || next.startsWith("/calendar-app?") ? next : "/portal");
}
