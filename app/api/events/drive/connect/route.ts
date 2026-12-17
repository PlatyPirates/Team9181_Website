import { NextResponse, type NextRequest } from "next/server";
import { getMember } from "@/lib/auth";
import { createClient } from "@/utils/supabase/server";
import { randomToken } from "@/lib/calendar/crypto";
import { publicUrl } from "@/lib/site-origin";
import { driveAuthUrl, driveReady } from "@/lib/events-drive";

const STATE_COOKIE = "evt_drive_state";

/** Team Events → Settings → Connect Google Drive (Leads with the settings permission). */
export async function GET(req: NextRequest) {
  const origin = publicUrl(req).origin;
  const settings = new URL("/portal/events/admin/settings", origin);
  const member = await getMember();
  if (!member || member.status !== "active") {
    return NextResponse.redirect(new URL(`/portal/login?next=${encodeURIComponent("/portal/events/admin/settings")}`, origin));
  }
  const { data: ok } = await (await createClient()).rpc("evt_can", { want: "settings" });
  if (ok !== true) return NextResponse.redirect(new URL("/portal/events", origin));
  if (!driveReady()) {
    settings.searchParams.set("drive", "not_configured");
    return NextResponse.redirect(settings);
  }
  // The redirect URI follows the host you're on; add each one to the Google Cloud OAuth client.
  const state = randomToken(24);
  const res = NextResponse.redirect(driveAuthUrl(state, `${origin}/api/events/drive/callback`));
  res.cookies.set(STATE_COOKIE, `${state}.${member.id}`, {
    httpOnly: true, secure: publicUrl(req).protocol === "https:", sameSite: "lax", path: "/api/events/drive", maxAge: 600,
  });
  return res;
}
