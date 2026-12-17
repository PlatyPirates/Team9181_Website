import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { getMember } from "@/lib/auth";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { encrypt } from "@/lib/calendar/crypto";
import { revokeToken } from "@/lib/calendar/google";
import { publicUrl } from "@/lib/site-origin";
import { driveReady, exchangeDriveCode } from "@/lib/events-drive";

const STATE_COOKIE = "evt_drive_state";

function same(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Google sends the Lead back here after allowing (or denying) Drive access. */
export async function GET(req: NextRequest) {
  const origin = publicUrl(req).origin;
  const back = (status: string) => {
    const u = new URL("/portal/events/admin/settings", origin);
    u.searchParams.set("drive", status);
    const res = NextResponse.redirect(u);
    res.cookies.set(STATE_COOKIE, "", { path: "/api/events/drive", maxAge: 0 });
    return res;
  };
  const member = await getMember();
  if (!member || member.status !== "active") return back("signed_out");
  const { data: ok } = await (await createClient()).rpc("evt_can", { want: "settings" });
  if (ok !== true) return back("denied");
  if (!driveReady()) return back("not_configured");
  const q = req.nextUrl.searchParams;
  const [state, uid] = (req.cookies.get(STATE_COOKIE)?.value ?? "").split(".");
  if (!state || uid !== member.id || !same(state, q.get("state") ?? "")) return back("expired");
  if (q.get("error") || !q.get("code")) return back("denied");
  try {
    const t = await exchangeDriveCode(q.get("code")!, `${origin}/api/events/drive/callback`);
    if (!t.hasDrive) {
      if (t.refreshToken) await revokeToken(t.refreshToken);
      return back("scope");
    }
    if (!t.refreshToken) return back("no_refresh");
    const admin = createAdminClient();
    const { error } = await admin.from("evt_drive").upsert({
      id: true,
      google_email: t.email,
      refresh_token_enc: encrypt(t.refreshToken),
      access_token_enc: encrypt(t.accessToken),
      access_expires_at: new Date(Date.now() + Math.max(60, t.expiresIn - 300) * 1000).toISOString(),
      connected_by: member.id,
      connected_at: new Date().toISOString(),
      last_error: null,
    });
    if (error) throw new Error(error.message);
    return back("connected");
  } catch (e) {
    console.error("[events] drive connect", e);
    return back("error");
  }
}
