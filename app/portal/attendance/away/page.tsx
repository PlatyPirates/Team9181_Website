import type { Metadata } from "next";
import { createClient } from "@/utils/supabase/server";
import { dayStartIso, getSettings, meetingsBetween, peopleNames, requireAtt } from "@/lib/attendance-server";
import { nowMs, addDays, awayLabel, clock, dayLabel, timeLabel, todayYmd, ymdLabel, type Meeting } from "@/lib/attendance";
import { AttNav } from "../_components/nav";
import { Empty, PageHead, Pill, muted, panel, sectionTitle } from "../_components/ui";
import { AwayForm, DeleteAway } from "./AwayForm";

export const metadata: Metadata = { title: "Away · Attendance / Hours" };

interface AwayRow { id: string; member_id: string; event_id: string | null; occurrence_start: string | null; date_from: string | null; date_to: string | null; kind: string; at_time: string | null; note: string | null }

function when(a: AwayRow, meetings: Map<string, Meeting>) {
  if (a.occurrence_start) {
    const m = meetings.get(`${a.event_id}|${new Date(a.occurrence_start).toISOString()}`);
    return `${dayLabel(a.occurrence_start)}${m ? ` · ${m.title} ${clock(m.start)}` : ""}`;
  }
  return a.date_from === a.date_to ? ymdLabel(a.date_from!) : `${ymdLabel(a.date_from!)} – ${ymdLabel(a.date_to!)}`;
}

export default async function AwayPage({ searchParams }: { searchParams: Promise<{ event?: string; occ?: string }> }) {
  const ctx = await requireAtt("/portal/attendance/away", "use");
  const q = await searchParams;
  const sb = await createClient();
  const settings = await getSettings(sb);
  const today = todayYmd();
  const from = dayStartIso(today);
  const meetings = await meetingsBetween(from, dayStartIso(addDays(today, 57)), settings.meeting_categories);
  const upcoming = meetings.filter((m) => Date.parse(m.end) > nowMs());
  const byKey = new Map(meetings.map((m) => [`${m.eventId}|${new Date(m.key).toISOString()}`, m]));
  const team = ctx.can("see_history");
  let query = sb.from("att_away").select("id, member_id, event_id, occurrence_start, date_from, date_to, kind, at_time, note")
    .or(`occurrence_start.gte.${from},date_to.gte.${today}`).order("occurrence_start", { nullsFirst: false }).order("date_from").limit(300);
  if (!team) query = query.eq("member_id", ctx.me.id);
  const { data } = await query;
  const rows = (data ?? []) as AwayRow[];
  const mine = rows.filter((r) => r.member_id === ctx.me.id);
  const others = rows.filter((r) => r.member_id !== ctx.me.id);
  const names = team ? await peopleNames(sb, others.map((r) => r.member_id)) : {};
  const pre = q.event && q.occ ? `${q.event}|${new Date(q.occ).toISOString()}` : null;
  let preMeeting = pre ? upcoming.find((m) => `${m.eventId}|${new Date(m.key).toISOString()}` === pre) ?? null : null;
  if (pre && !preMeeting && /^[0-9a-f-]{36}$/i.test(q.event!) && !Number.isNaN(Date.parse(q.occ!)) && Date.parse(q.occ!) > nowMs()) {
    // Opened from a calendar event that isn't in a meeting category: offer that one too.
    const { data: ev } = await sb.from("calendar_events").select("id, title, location, starts_at, ends_at").eq("id", q.event!).maybeSingle();
    if (ev) {
      const start = new Date(q.occ!).toISOString();
      const end = new Date(Date.parse(start) + Date.parse(ev.ends_at as string) - Date.parse(ev.starts_at as string)).toISOString();
      preMeeting = { eventId: ev.id as string, key: start, title: ev.title as string, start, end, location: (ev.location as string | null) ?? null };
      upcoming.unshift(preMeeting);
    }
  }

  return (
    <main className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHead eyebrowText="ATT · Away" title="I'll be away">
        Let mentors know ahead of time when you&apos;ll miss a meeting, come late, leave early or join online. Mentors see it on the meeting.
      </PageHead>
      <AttNav active="away" ctx={ctx} />
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <AwayForm meetings={upcoming} preselect={preMeeting ? `${preMeeting.eventId}|${preMeeting.key}` : null} />
        <section>
          <h2 className={sectionTitle}>My notices</h2>
          {!mine.length ? <div className="mt-2"><Empty>None coming up.</Empty></div> : (
            <ul className="mt-2 space-y-2">
              {mine.map((a) => (
                <li key={a.id} className={`${panel} flex items-start justify-between gap-2 py-3`}>
                  <div>
                    <div className="text-sm font-semibold text-[color:var(--p-text)]">{when(a, byKey)}</div>
                    <div className={`text-xs ${muted}`}>{awayLabel(a.kind)}{a.at_time ? ` · ${timeLabel(a.at_time)}` : ""}{a.note ? ` · ${a.note}` : ""}</div>
                  </div>
                  <DeleteAway id={a.id} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {team && (
        <section className="mt-10">
          <h2 className={sectionTitle}>Team notices</h2>
          <p className={`text-sm ${muted}`}>Everyone&apos;s upcoming notices, with their notes (mentors and Leads only).</p>
          {!others.length ? <div className="mt-2"><Empty>Nobody has said they&apos;ll be away.</Empty></div> : (
            <table className="mt-3 w-full text-sm">
              <tbody>
                {others.map((a) => (
                  <tr key={a.id} className="border-b border-[color:var(--p-border)]">
                    <td className="py-2 pr-3 text-[color:var(--p-text)]">{when(a, byKey)}</td>
                    <td className="py-2 pr-3 font-semibold text-[color:var(--p-text)]">{names[a.member_id] ?? "Someone"}</td>
                    <td className="py-2 pr-3"><Pill tone={a.kind === "away" ? "bad" : a.kind === "online" ? "info" : "warn"}>{awayLabel(a.kind)}{a.at_time ? ` ${timeLabel(a.at_time)}` : ""}</Pill></td>
                    <td className={`py-2 ${muted}`}>{a.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </main>
  );
}
