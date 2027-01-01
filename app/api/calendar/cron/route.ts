import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { runBackgroundJobs } from "@/lib/background-jobs";
import { sendDashboardAlerts } from "@/lib/dashboard-notify";
import { closeForgotten } from "@/lib/attendance-notify";
import { syncDirtyLinks } from "@/lib/calendar/google-sync";

// Called by Supabase pg_cron + pg_net (cron_tick, on the Lead's schedule) with
// "Authorization: Bearer <CALENDAR_CRON_SECRET>". Retries Google pushes,
// rolls new dates into each member's Google window, and sends fallback
// email / ntfy reminders. Also runs Training's jobs (badge alerts, due-soon /
// overdue alerts and the assigner digest): once a day after 4 PM Chicago, or
// more often when a Lead ticks "check more often" in Training > Settings.

export const maxDuration = 60;

function authorized(req: NextRequest): boolean {
  const secret = process.env.CALENDAR_CRON_SECRET || process.env.CRON_SECRET;
  if (!secret) return false;
  const got = req.headers.get("authorization") ?? "";
  const want = `Bearer ${secret}`;
  const a = Buffer.from(got);
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function run(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  // cron_tick() (migration 0033) sends {"minutes": N}, the Lead's schedule.
  // From 0106 it also says which Google directions are due, and may call for those alone.
  let tickMinutes = 30;
  const google = { push: true, pull: true };
  if (req.method === "POST") {
    const body = (await req.json().catch(() => null)) as { minutes?: unknown; google_push?: unknown; google_pull?: unknown; only_google?: unknown; only_dash?: unknown; only_attendance?: unknown } | null;
    // A poll is about to close (0111): just the dashboard's messages.
    if (body?.only_dash === true) return NextResponse.json({ dashboard: await sendDashboardAlerts() });
    // Someone is past their check-out time (0120), maybe after the schedule's hours: just that.
    if (body?.only_attendance === true) return NextResponse.json({ attendance: await closeForgotten() });
    if (typeof body?.minutes === "number" && body.minutes > 0) tickMinutes = body.minutes;
    google.push = body?.google_push !== false;
    google.pull = body?.google_pull !== false;
    if (body?.only_google === true) return NextResponse.json({ google: await syncDirtyLinks(45_000, google) });
  }
  return NextResponse.json(await runBackgroundJobs(tickMinutes, google));
}

export const GET = run;
export const POST = run;
