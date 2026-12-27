import { after } from "next/server";
import { getMember } from "@/lib/auth";
import { sendDashboardAlerts } from "@/lib/dashboard-notify";

/** The browser calls this after a change that queued alerts. It takes no input: it only sends what the database already queued. */
export async function POST() {
  const me = await getMember();
  if (!me || me.status !== "active") return new Response(null, { status: 401 });
  after(() => sendDashboardAlerts().catch((e) => console.error("[dashboard] alerts failed", e)));
  return new Response(null, { status: 202 });
}
