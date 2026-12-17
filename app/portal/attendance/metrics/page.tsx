import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { currentSeason, dayStartIso, getSeasons, getSettings, meetingsBetween, requireAtt } from "@/lib/attendance-server";
import { counts, nowMs, addDays, clock, dayLabel, hours, ymdLabel } from "@/lib/attendance";
import { AttNav } from "../_components/nav";
import { inputBase, Choices, PageHead, Stat, muted, panel, sectionTitle, table, td, th } from "../_components/ui";
import { RANGES, pickRange } from "../_components/range";

export const metadata: Metadata = { title: "Metrics · Attendance / Hours" };

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const hourLabel = (h: number) => `${((h + 11) % 12) + 1}${h < 12 ? "a" : "p"}`;
// One hue (the app's indigo), light to dark by value.
const cell = (v: number, max: number) => (v <= 0 ? "transparent" : `color-mix(in oklab, #4338ca ${Math.round(12 + (v / max) * 83)}%, transparent)`);

type Heat = { dow: number; hour: number; avg_people?: number; person_hours?: number; days?: number; notices?: number };

export default async function MetricsPage({ searchParams }: { searchParams: Promise<{ range?: string; from?: string; to?: string; who?: string; view?: string }> }) {
  const ctx = await requireAtt("/portal/attendance/metrics", "metrics");
  const q = await searchParams;
  const sb = await createClient();
  const [settings, seasons] = await Promise.all([getSettings(sb), getSeasons(sb)]);
  const r = pickRange(q, currentSeason(seasons));
  const who = q.who === "students" || q.who === "adults" ? q.who : null;
  const view = q.view === "away" ? "away" : "people";
  const fromIso = dayStartIso(r.from);
  const toIso = dayStartIso(addDays(r.to, 1));
  const [{ data: heat }, { data: awayHeat }, { data: daily }, { data: sess }, { data: away }, meetings] = await Promise.all([
    sb.rpc("att_heatmap", { p_from: r.from, p_to: r.to, p_role: who }),
    sb.rpc("att_away_heatmap", { p_from: r.from, p_to: r.to }),
    sb.rpc("att_daily", { p_from: r.from, p_to: r.to }),
    sb.from("att_sessions").select("member_id, started_at, ended_at, excluded, kind, review").gte("started_at", fromIso).lt("started_at", toIso).limit(10000),
    sb.rpc("att_away_between", { p_from: fromIso, p_to: toIso }),
    meetingsBetween(fromIso, toIso, settings.meeting_categories),
  ]);
  const H = ((view === "away" ? awayHeat : heat) ?? []) as Heat[];
  const val = (h: Heat) => Number(view === "away" ? h.notices : h.avg_people) || 0;
  const hrs = H.map((h) => h.hour);
  const h0 = Math.min(15, ...hrs);
  const h1 = Math.max(21, ...hrs);
  const cols = Array.from({ length: h1 - h0 + 1 }, (_, i) => h0 + i);
  const grid = new Map(H.map((h) => [`${h.dow}:${h.hour}`, h]));
  const max = Math.max(1, ...H.map(val));

  const D = ((daily ?? []) as { day: string; people: number; hours: number }[]).map((d) => ({ ...d, people: Number(d.people), hours: Number(d.hours) }));
  const S = ((sess ?? []) as { member_id: string; started_at: string; ended_at: string | null; excluded: boolean; kind: string; review: string | null }[]).filter((s) => counts(s));
  const totalHours = D.reduce((n, d) => n + d.hours, 0);
  const people = new Set(S.map((s) => s.member_id)).size;
  const avgPerDay = D.length ? D.reduce((n, d) => n + d.people, 0) / D.length : 0;
  const closed = S.filter((s) => s.ended_at);
  const avgStay = closed.length ? closed.reduce((n, s) => n + (Date.parse(s.ended_at!) - Date.parse(s.started_at)), 0) / closed.length / 3600000 : 0;
  const maxDay = Math.max(1, ...D.map((d) => d.people));

  const A = (away ?? []) as { event_id: string | null; occurrence_start: string | null; kind: string; member_id: string }[];
  const past = meetings.filter((m) => Date.parse(m.start) < nowMs()).reverse();
  const meetRows = past.slice(0, 40).map((m) => {
    const a = Date.parse(m.start), b = Date.parse(m.end);
    const here = new Set(S.filter((s) => Date.parse(s.started_at) < b && (s.ended_at ? Date.parse(s.ended_at) : nowMs()) > a).map((s) => s.member_id));
    const notices = A.filter((x) => x.event_id === m.eventId && x.occurrence_start && new Date(x.occurrence_start).toISOString() === new Date(m.key).toISOString());
    return { m, here: here.size, away: notices.filter((x) => x.kind === "away").length, other: notices.filter((x) => x.kind !== "away").length };
  });
  const link = (o: Record<string, string | null>) => {
    const p = new URLSearchParams();
    Object.entries({ range: r.key === "custom" ? null : r.key, from: r.key === "custom" ? r.from : null, to: r.key === "custom" ? r.to : null, who, view, ...o })
      .forEach(([k, v]) => { if (v) p.set(k, v); });
    return `/portal/attendance/metrics?${p}`;
  };

  return (
    <main className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHead eyebrowText="ATT · Metrics" title="Metrics">
        When people actually come, so meeting days and times can fit the team. {r.label}.
      </PageHead>
      <AttNav active="metrics" ctx={ctx} />
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Choices active={r.key} items={RANGES.map((x) => ({ ...x, href: link({ range: x.key, from: null, to: null }) }))} />
        <Choices active={who ?? "all"} items={[{ key: "all", label: "Everyone", href: link({ who: null }) }, { key: "students", label: "Students", href: link({ who: "students" }) }, { key: "adults", label: "Adults", href: link({ who: "adults" }) }]} />
        <form className="flex items-center gap-1 text-sm" action="/portal/attendance/metrics">
          <input type="date" name="from" defaultValue={r.from} className={inputBase} />
          <span className={muted}>to</span>
          <input type="date" name="to" defaultValue={r.to} className={inputBase} />
          <button className="rounded px-2 py-1 text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)]">Go</button>
        </form>
        <a className="text-sm text-[color:var(--p-accent)] hover:underline" href={`/portal/attendance/export?from=${r.from}&to=${r.to}`}>CSV</a>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Hours on deck" value={hours(totalHours, settings.hours_format)} sub={`${D.length} days with anyone in`} />
        <Stat label="People who came" value={people} />
        <Stat label="Average per day" value={avgPerDay.toFixed(1)} sub="people, on days with anyone in" />
        <Stat label="Average stay" value={hours(avgStay, settings.hours_format)} />
      </div>

      <section className={`${panel} mt-6`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className={sectionTitle}>{view === "away" ? "Planned absences by day and hour" : "Busy times"}</h2>
          <Choices active={view} items={[{ key: "people", label: "Who came", href: link({ view: null }) }, { key: "away", label: "Planned absences", href: link({ view: "away" }) }]} />
        </div>
        <p className={`mt-1 text-sm ${muted}`}>
          {view === "away" ? "Count of \"not coming\" and \"arriving late\" notices, by when the meeting started." : "Average people in the shop in each hour, over the days that weekday had anyone in. Hover a square for details."}
        </p>
        <div className="mt-4 overflow-x-auto">
          <table className="border-separate border-spacing-[2px] text-xs">
            <thead>
              <tr><th />{cols.map((h) => <th key={h} className={`px-1 font-mono font-normal ${muted}`}>{hourLabel(h)}</th>)}</tr>
            </thead>
            <tbody>
              {DAYS.map((d, i) => (
                <tr key={d}>
                  <th className={`pr-2 text-right font-mono font-normal ${muted}`}>{d}</th>
                  {cols.map((h) => {
                    const c = grid.get(`${i}:${h}`);
                    const v = c ? val(c) : 0;
                    return (
                      <td key={h} title={c ? (view === "away" ? `${d} ${hourLabel(h)}: ${v} notices` : `${d} ${hourLabel(h)}: ${v} people on average, ${c.person_hours} person-hours over ${c.days} days`) : `${d} ${hourLabel(h)}: nobody`}
                        className="h-8 w-10 rounded-[4px] border border-[color:var(--p-border)] text-center tabular-nums text-[color:var(--p-text)]"
                        style={{ background: cell(v, max), color: v / max > 0.55 ? "#fff" : undefined }}>
                        {v ? (view === "away" ? v : v.toFixed(v < 10 ? 1 : 0)) : ""}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className={`${panel} mt-6`}>
        <h2 className={sectionTitle}>People per day</h2>
        {!D.length ? <p className={`mt-2 text-sm ${muted}`}>No check-ins in this range.</p> : (
          <div className="mt-4 flex h-40 items-end gap-[2px] overflow-x-auto border-b border-[color:var(--p-border)]">
            {D.map((d) => (
              <div key={d.day} title={`${ymdLabel(d.day)}: ${d.people} people, ${d.hours} h`} className="group flex h-full min-w-[6px] flex-1 flex-col justify-end">
                <div className="rounded-t-[4px] bg-[#4338ca] group-hover:bg-[#312e81] [[data-portal-theme=dark]_&]:bg-[#818cf8]" style={{ height: `${(d.people / maxDay) * 100}%` }} />
              </div>
            ))}
          </div>
        )}
        {D.length > 0 && <div className={`mt-1 flex justify-between text-xs ${muted}`}><span>{ymdLabel(D[0].day)}</span><span>most: {maxDay} people</span><span>{ymdLabel(D[D.length - 1].day)}</span></div>}
      </section>

      <section className={`${panel} mt-6`}>
        <h2 className={sectionTitle}>Meeting by meeting</h2>
        <p className={`mt-1 text-sm ${muted}`}>Team meetings on the calendar ({settings.meeting_categories.length ? "categories picked in Settings" : "pick meeting categories in Settings"}), newest first.</p>
        {!meetRows.length ? <p className={`mt-2 text-sm ${muted}`}>No meetings in this range.</p> : (
          <div className="mt-3 overflow-x-auto">
            <table className={table}>
              <thead><tr><th className={th}>Meeting</th><th className={th}>When</th><th className={`${th} text-right`}>Came</th><th className={`${th} text-right`}>Said not coming</th><th className={`${th} text-right`}>Late / early / online</th></tr></thead>
              <tbody>
                {meetRows.map(({ m, here, away: no, other }) => (
                  <tr key={`${m.eventId}${m.key}`}>
                    <td className={td}>{m.title}</td>
                    <td className={td}>{dayLabel(m.start)} · {clock(m.start)}–{clock(m.end)}</td>
                    <td className={`${td} text-right font-semibold tabular-nums`}>{here}</td>
                    <td className={`${td} text-right tabular-nums`}>{no || ""}</td>
                    <td className={`${td} text-right tabular-nums`}>{other || ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className={`mt-6 text-sm ${muted}`}>Per-person hours are under <Link className="text-[color:var(--p-accent)] hover:underline" href="/portal/attendance/people">People</Link>.</p>
    </main>
  );
}
