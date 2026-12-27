import type { Metadata } from "next";
import { createClient } from "@/utils/supabase/server";
import { getSettings, meetingsBetween, requireAtt } from "@/lib/attendance-server";
import { nowMs, SESSION_COLS, type SessionRow } from "@/lib/attendance";
import { AttNav } from "../_components/nav";
import { PageHead } from "../_components/ui";
import { FixForm } from "./FixForm";

export const metadata: Metadata = { title: "Fix a time · Attendance / Hours" };

export default async function FixPage({ searchParams }: { searchParams: Promise<{ kind?: string; session?: string; current?: string; event?: string; occ?: string }> }) {
  const ctx = await requireAtt("/portal/attendance/fix", "use");
  const q = await searchParams;
  const sb = await createClient();
  const settings = await getSettings(sb);
  const since = new Date(nowMs() - settings.fix_days * 86400000).toISOString();
  const { data } = await sb.from("att_sessions").select(SESSION_COLS).eq("member_id", ctx.me.id).gte("started_at", since).order("started_at", { ascending: false }).limit(40);
  const sessions = (data ?? []) as SessionRow[];
  const kind = q.kind === "out" || q.kind === "missing" ? q.kind : q.kind === "in" ? "in" : sessions.length ? "out" : "missing";
  let session = q.session ?? null;
  if (q.current) session = sessions.find((s) => !s.ended_at)?.id ?? session;
  // Prefill with the meeting nearest to the session being fixed (or the most recent one).
  const ref = sessions.find((s) => s.id === session) ?? sessions[0];
  const at = ref ? Date.parse(ref.started_at) : nowMs();
  const [meetings, all] = await Promise.all([
    meetingsBetween(new Date(at - 2 * 86400000).toISOString(), new Date(at + 86400000).toISOString(), settings.meeting_categories),
    // Every meeting in the fixable window, so a new entry can be linked to one it overlaps.
    meetingsBetween(since, new Date(nowMs()).toISOString(), settings.meeting_categories),
  ]);
  const near = meetings.filter((m) => Date.parse(m.start) <= at + 6 * 3600000).sort((a, b) => Math.abs(Date.parse(a.start) - at) - Math.abs(Date.parse(b.start) - at))[0];
  // "I forgot to check in": that meeting, from its start until now (or its end, if it's over).
  const missed = kind === "missing" ? all.find((m) => m.eventId === q.event && Date.parse(m.key) === Date.parse(q.occ ?? "")) : undefined;
  const about = missed ?? near;
  return (
    <main className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHead eyebrowText="ATT · Fix a time" title={kind === "missing" ? "Add a time entry" : "Fix a time"}>
        A mentor or Lead approves each entry and fix. You can fix the last {settings.fix_days} days; ask a Lead about anything older.
      </PageHead>
      <AttNav active="requests" ctx={ctx} />
      <div className="mt-6">
        <FixForm sessions={sessions} kind={kind} session={session} fmt={settings.hours_format}
          meeting={about ? { start: about.start, end: about.end, title: about.title } : null}
          left={missed ? new Date(Math.min(nowMs(), Date.parse(missed.end))).toISOString() : undefined}
          meetings={all.map((m) => ({ eventId: m.eventId, key: m.key, title: m.title, start: m.start, end: m.end }))} />
      </div>
    </main>
  );
}
