import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { runBackgroundJobs } from "@/lib/background-jobs";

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
  let tickMinutes = 30;
  if (req.method === "POST") {
    const body = (await req.json().catch(() => null)) as { minutes?: unknown } | null;
    if (typeof body?.minutes === "number" && body.minutes > 0) tickMinutes = body.minutes;
  }
  return NextResponse.json(await runBackgroundJobs(tickMinutes));
}

export const GET = run;
export const POST = run;
