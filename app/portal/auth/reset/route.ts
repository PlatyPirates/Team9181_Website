import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { publicUrl } from "@/lib/site-origin";

/**
 * Where the "reset your password" email link lands.
 *
 * The email template links here with ?token_hash=...&type=recovery, which works
 * even when the email is opened on a different device than the one that asked
 * for it. A ?code=... link (Supabase's default template) also works, but only in
 * the same browser. On success the person is signed in just long enough to pick
 * a new password on /portal/reset-password.
 */
export async function GET(request: NextRequest) {
  const url = publicUrl(request);
  const tokenHash = url.searchParams.get("token_hash");
  const code = url.searchParams.get("code");

  const sb = await createClient();
  let ok = false;
  if (tokenHash) {
    ok = !(await sb.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" })).error;
  } else if (code) {
    ok = !(await sb.auth.exchangeCodeForSession(code)).error;
  }

  const dest = new URL(url);
  dest.search = "";
  if (ok) {
    dest.pathname = "/portal/reset-password";
  } else {
    dest.pathname = "/portal/forgot-password";
    dest.searchParams.set("expired", "1");
  }
  return NextResponse.redirect(dest);
}
