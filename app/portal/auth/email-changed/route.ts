import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/utils/supabase/server";
import { publicUrl } from "@/lib/site-origin";

/**
 * Where the "confirm your new email" link lands. Supabase has already accepted the
 * link before redirecting here with ?code=..., so the code swap is only to refresh
 * the session (it fails harmlessly on another device). A ?token_hash link is verified here.
 * Supabase reports a bad or expired link with ?error=...
 */
export async function GET(request: NextRequest) {
  const url = publicUrl(request);
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = (url.searchParams.get("type") ?? "email_change") as EmailOtpType;
  const failed = Boolean(url.searchParams.get("error") || url.searchParams.get("error_code"));

  const sb = await createClient();
  let ok = !failed;
  if (code) await sb.auth.exchangeCodeForSession(code);
  else if (tokenHash) ok = !(await sb.auth.verifyOtp({ token_hash: tokenHash, type })).error;

  const dest = new URL(url);
  dest.search = "";
  dest.pathname = "/portal/profile";
  dest.searchParams.set("email", ok ? "confirmed" : "expired");
  dest.hash = "sign-in-email";
  return NextResponse.redirect(dest);
}
