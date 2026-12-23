import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { getTypes, requireEvt } from "@/lib/events-server";
import { loadImpact, seasonRange } from "@/lib/events-impact";
import { HOUR_TYPES, hoursLabel } from "@/lib/events";
import { EvtNav } from "../_components/nav";
import { Choices, PageHead, Stat, TypeChip, btnGhost, muted, sectionTitle, table, td, th } from "../_components/ui";

export const metadata: Metadata = { title: "Impact log · Team Events" };

export default async function ImpactPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const ctx = await requireEvt("/portal/events/impact", "use");
  const season = seasonRange((await searchParams).year);
  const sb = await createClient();
  const [types, { events, members }] = await Promise.all([getTypes(sb), loadImpact(season.from, season.to)]);
  const typeOf = (k: string) => types.find((t) => t.key === k);
  const hourType = (k: string) => typeOf(k)?.hour_type ?? null;
  const reached = events.reduce((a, e) => a + (e.reached ?? 0), 0);
  const byType = HOUR_TYPES.map((h) => ({ ...h, hours: events.filter((e) => (e.hours_as ?? hourType(e.type_key)) === h.key).reduce((a, e) => a + e.hours, 0) }));
  const years = [season.year + 1, season.year, season.year - 1, season.year - 2];
  const showNoShows = members.some((m) => m.no_shows > 0);
  return (
    <main className="mx-auto max-w-[1200px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHead eyebrowText="EVT · Team Events" title="Impact log"
        actions={ctx.can("export") ? <a href={`/portal/events/impact/export?year=${season.year}`} className={btnGhost}>Download CSV</a> : undefined}>
        Every finished team event for the {season.label} season, for Impact and Inspire award write-ups and grant reports.
      </PageHead>
      <EvtNav active="impact" ctx={ctx} />
      <div className="mt-5"><Choices active={String(season.year)} items={years.map((y) => ({ key: String(y), label: `${y}-${String((y + 1) % 100).padStart(2, "0")}`, href: `/portal/events/impact?year=${y}` }))} /></div>

      <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Events" value={events.length} />
        <Stat label="People reached" value={reached.toLocaleString()} sub={events.some((e) => e.reached_estimate) ? "some estimated" : undefined} />
        {byType.map((h) => <Stat key={h.key} label={`${h.label} hours`} value={hoursLabel(h.hours)} />)}
      </div>

      <section className="mt-8">
        <h2 className={sectionTitle}>Events</h2>
        {events.length ? (
          <div className="mt-3 overflow-x-auto">
            <table className={`${table} min-w-[720px]`}>
              <thead><tr><th className={th}>Date</th><th className={th}>Event</th><th className={th}>Crew</th><th className={th}>Hours</th><th className={th}>Reached</th><th className={th}>What happened</th></tr></thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.id}>
                    <td className={`${td} whitespace-nowrap`}>{new Date(e.starts_at).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" })}</td>
                    <td className={td}><Link className="font-semibold underline-offset-2 hover:underline" href={`/portal/events/${e.id}`}>{e.title}</Link><div className="mt-1"><TypeChip type={typeOf(e.type_key)} /></div></td>
                    <td className={td}>{e.crew}</td>
                    <td className={`${td} tabular-nums`}>{hoursLabel(e.hours)}</td>
                    <td className={td}>{e.reached != null ? `${e.reached_estimate ? "~" : ""}${e.reached.toLocaleString()}` : "—"}{e.audience?.length ? <div className={`text-xs ${muted}`}>{e.audience.join(", ")}</div> : null}</td>
                    <td className={`${td} text-sm`}>{e.outcome ?? <span className={muted}>No wrap-up yet</span>}{e.partners ? <div className={`text-xs ${muted}`}>With {e.partners}</div> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className={`mt-2 text-sm ${muted}`}>No finished team events this season yet.</p>}
      </section>

      <section className="mt-8">
        <h2 className={sectionTitle}>{ctx.can("impact") ? "Hours by member" : "Your hours"}</h2>
        {members.length ? (
          <div className="mt-3 overflow-x-auto">
            <table className={`${table} min-w-[560px]`}>
              <thead><tr><th className={th}>Member</th><th className={th}>Events</th>{HOUR_TYPES.map((h) => <th key={h.key} className={th}>{h.label}</th>)}{showNoShows && <th className={th}>No-shows</th>}</tr></thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.member_id}>
                    <td className={td}>{m.name}<div className={`text-xs capitalize ${muted}`}>{m.role}</div></td>
                    <td className={td}>{m.events}</td>
                    {HOUR_TYPES.map((h) => <td key={h.key} className={`${td} tabular-nums`}>{m[h.key] ? hoursLabel(m[h.key]) : "—"}</td>)}
                    {showNoShows && <td className={td}>{m.no_shows || ""}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className={`mt-2 text-sm ${muted}`}>No event hours yet this season.</p>}
      </section>
    </main>
  );
}
