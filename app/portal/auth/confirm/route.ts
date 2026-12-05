import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/utils/supabase/server";

/**
 * Where the "confirm your email" link lands.
 *
 * Supabase confirms the address before it redirects here with ?code=..., so a code
 * means the email is confirmed even if the code can't be swapped for a session
 * (for example when the link is opened on a different device than the signup).
 * A ?token_hash=...&type=... link (custom email template) is verified here instead.
 * Either way the person is sent to sign in, which reports pending / deactivated accounts.
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;

  const sb = await createClient();
  let confirmed = false;
  if (code) {
    const { error } = await sb.auth.exchangeCodeForSession(code);
    if (!error) await sb.auth.signOut();
    confirmed = true;
  } else if (tokenHash && type) {
    const { error } = await sb.auth.verifyOtp({ token_hash: tokenHash, type });
    if (!error) {
      await sb.auth.signOut();
      confirmed = true;
    }
  }

  const dest = url.clone();
  dest.pathname = "/portal/login";
  dest.search = "";
  dest.searchParams.set("confirmed", confirmed ? "1" : "expired");
  return NextResponse.redirect(dest);
}
