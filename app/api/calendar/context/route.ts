import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { getCalendarContext } from "@/lib/calendar/server";
import { profileGateBlocks } from "@/lib/profile-server";

const say = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

/** What the Calendar app (/calendar-app) needs to know about the member. The portal's page gets the same from the server. */
export async function GET() {
  const member = await getMember();
  if (!member || member.status !== "active") return say({ error: "Sign in first." }, 401);
  if (await profileGateBlocks(member)) return say({ error: "Finish your profile first.", setup: true }, 403);
  try {
    return say(await getCalendarContext(member));
  } catch (e) {
    return say({ error: e instanceof Error ? e.message : "Couldn't load the calendar." }, 500);
  }
}
