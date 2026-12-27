import type { Metadata } from "next";
import { createClient } from "@/utils/supabase/server";
import { getSettings, meetingsBetween, requireAtt } from "@/lib/attendance-server";
import { nowMs, SESSION_COLS, type FixRow, type SessionRow } from "@/lib/attendance";
import { AttNav } from "../_components/nav";
import { PageHead } from "../_components/ui";
import { FixForm } from "./FixForm";

export const metadata: Metadata = { title: "Fix a time · Attendance / Hours" };

/**
 * One form for a time entry's start, end and description.
 * ?session= an entry, ?current=1 the one running now ("I got here earlier"), ?request= a new entry still
 * waiting, ?kind=missing a new one, with &event=&occ= for a meeting they forgot to check in to.
 */
export default async function FixPage({ searchParams }: { searchParams: Promise<{ kind?: string; session?: string; current?: string; request?: string; event?: string; occ?: string }> }) {
  const ctx = await requireAtt("/portal/attendance/fix", "use");
  const q = await searchParams;
  const sb = await createClient();
  const settings = await getSettings(sb);
  const now = nowMs();
  const since = new Date(now - settings.fix_days * 86400000).toISOString();
  const [{ data }, { data: reqs }, meetings] = await Promise.all([
    sb.from("att_sessions").select(SESSION_COLS).eq("member_id", ctx.me.id).gte("started_at", since).order("started_at", { ascending: false }).limit(40),
    sb.from("att_fix_requests").select("*").eq("member_id", ctx.me.id).eq("status", "pending").neq("kind", "delete"),
    meetingsBetween(since, new Date(now).toISOString(), settings.meeting_categories),
  ]);
  const sessions = (data ?? []) as SessionRow[];
  const requests = (reqs ?? []) as FixRow[];
  const asked = requests.find((r) => r.id === q.request) ?? null;
  const request = asked && !asked.session_id ? asked : null;
  const session = asked?.session_id ?? (q.current ? sessions.find((s) => !s.ended_at)?.id : q.session) ?? null;
  const kind = request || (q.kind === "missing" && !session) || !sessions.length ? "missing" : "edit";

  // Times to start from: the meeting they arrived for, or the one they forgot to check in to (up to now, or its end).
  const running = q.current ? sessions.find((s) => s.id === session) : undefined;
  const early = running && meetings.find((m) => Date.parse(m.start) < Date.parse(running.started_at) && Date.parse(m.end) > Date.parse(running.started_at));
  const missed = kind === "missing" ? meetings.find((m) => m.eventId === q.event && Date.parse(m.key) === Date.parse(q.occ ?? "")) : undefined;
  const hint = missed ? { start: missed.start, end: new Date(Math.min(now, Date.parse(missed.end))).toISOString() } : { start: early?.start };

  return (
    <main className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHead eyebrowText="ATT · Fix a time" title={kind === "missing" ? (request ? "Change a time entry" : "Add a time entry") : "Change a time entry"}>
        Set the times and what you did together. It&apos;s one request, and you can change it until it&apos;s approved. Entries go back {settings.fix_days} days; ask a Lead about anything older.
      </PageHead>
      <AttNav active="requests" ctx={ctx} />
      <div className="mt-6">
        <FixForm uid={ctx.me.id} sessions={sessions} requests={requests} kind={kind} session={session} request={request} hint={hint}
          photoMode={settings.track_photo} fmt={settings.hours_format}
          meetings={meetings.map((m) => ({ eventId: m.eventId, key: m.key, title: m.title, start: m.start, end: m.end }))} />
      </div>
    </main>
  );
}
