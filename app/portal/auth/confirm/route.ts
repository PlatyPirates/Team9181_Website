import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/utils/supabase/server";
import { publicUrl } from "@/lib/site-origin";

/**
 * Where the "confirm your email" link lands.
 *
 * Our email template links here directly with ?token_hash=...&type=email, so the
 * link people see is on team9181.org and works on any device. Supabase's default
 * link (?code=..., after a stop at supabase.co) also works: Supabase confirms the
 * address before redirecting, so a code means confirmed even if it can't be
 * swapped for a session on this device.
 *
 * Either way the person lands on /portal/auth/confirmed, which says the email is
 * confirmed and whether the account is still waiting for approval. They're left
 * signed out, so signing in later still explains a pending account.
 */
export async function GET(request: NextRequest) {
  const url = publicUrl(request);
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = (url.searchParams.get("type") ?? "email") as EmailOtpType;

  const sb = await createClient();
  let confirmed = false;
  let signedIn = false;
  if (tokenHash) {
    const { error } = await sb.auth.verifyOtp({ token_hash: tokenHash, type });
    confirmed = signedIn = !error;
  } else if (code) {
    const { error } = await sb.auth.exchangeCodeForSession(code);
    signedIn = !error;
    confirmed = true;
  }

  let status = "unknown";
  if (signedIn) {
    const { data: { user } } = await sb.auth.getUser();
    if (user) {
      const { data: p } = await sb.from("profiles").select("status").eq("id", user.id).maybeSingle();
      if (p?.status) status = p.status as string;
    }
    await sb.auth.signOut();
  }

  const dest = new URL(url);
  dest.search = "";
  if (confirmed) {
    dest.pathname = "/portal/auth/confirmed";
    dest.searchParams.set("status", status);
  } else {
    dest.pathname = "/portal/login";
    dest.searchParams.set("confirmed", "expired");
  }
  return NextResponse.redirect(dest);
}
