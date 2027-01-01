import { after } from "next/server";
import { getMember } from "@/lib/auth";
import { sendChecklistAlerts } from "@/lib/checklists-notify";

/** The browser calls this after a change that queued alerts. It takes no input: it only sends what the database already queued. */
export async function POST() {
  const me = await getMember();
  if (!me || me.status !== "active") return new Response(null, { status: 401 });
  after(() => sendChecklistAlerts().catch((e) => console.error("[checklists] alerts failed", e)));
  return new Response(null, { status: 202 });
}
