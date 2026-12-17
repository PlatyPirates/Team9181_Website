"use server";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { requestOrigin } from "@/lib/site-origin";
import { notifyNewSignup } from "@/lib/recruiting-server";
import { claimInvite } from "@/lib/recruit-invite";

export interface SignupState { error?: string }

const usernameRe = /^[a-z0-9](?:[a-z0-9._-]{1,30})[a-z0-9]$/;

export async function signupAction(_prev: SignupState, formData: FormData): Promise<SignupState> {
  const full_name = String(formData.get("full_name") ?? "").trim();
  const username = String(formData.get("username") ?? "").trim().toLowerCase();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const joiningRaw = String(formData.get("joining_as") ?? "student");
  const joining_as = ["student", "mentor", "parent"].includes(joiningRaw) ? joiningRaw : "student";
  const student_names =
    joining_as === "parent"
      ? String(formData.get("student_names") ?? "")
          .split(/\r?\n/)
          .map((n) => n.trim().slice(0, 120))
          .filter(Boolean)
          .slice(0, 6)
      : [];
  if (joining_as === "parent" && student_names.length === 0)
    return { error: "Add your student's name so a Lead can link you." };
  if (!full_name || !username || !email || !password)
    return { error: "Fill in every field." };
  if (!usernameRe.test(username))
    return { error: "Username: 3–32 chars, letters/numbers/._- only." };
  if (password.length < 8)
    return { error: "Password must be at least 8 characters." };

  const sb = await createClient();
  const origin = await requestOrigin();
  const { data, error } = await sb.auth.signUp({
    email,
    password,
    options: {
      data: { full_name, username, joining_as, student_names },
      // The confirmation link in the email lands here, then on the sign-in page.
      emailRedirectTo: `${origin}/portal/auth/confirm`,
    },
  });
  if (error) return { error: error.message };
  // Supabase answers an already-registered email with a user that has no identities.
  if (data.user && data.user.identities?.length === 0)
    return { error: "An account with this email already exists. Sign in, or use Forgot password." };

  // Signed up from a Join Us invite: link the account to the form, approved when the email matches.
  const invite = String(formData.get("invite") ?? "");
  const approved = invite && data.user ? await claimInvite(invite, data.user.id, email) : false;

  // Tell the team (email + phone) once the response is on its way.
  after(() => notifyNewSignup({ full_name, username, email, joining_as, student_names }));

  // The trigger created a 'pending' profile. With email confirmation on there is no
  // session yet; if confirmation is off, sign out so everyone goes through sign-in,
  // which explains pending / deactivated accounts.
  if (data.session) {
    await sb.auth.signOut();
    redirect(approved ? "/portal/signup/welcome?invited=1" : "/portal/signup/welcome");
  }
  redirect(approved ? "/portal/signup/welcome?confirm=1&invited=1" : "/portal/signup/welcome?confirm=1");
}
