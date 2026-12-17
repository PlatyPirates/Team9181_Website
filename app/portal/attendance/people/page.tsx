import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { currentSeason, getSeasons, getSettings, requireAtt } from "@/lib/attendance-server";
import { dayLabel, hours } from "@/lib/attendance";
import { AttNav } from "../_components/nav";
import { Choices, PageHead, Pill, muted, table, td, th } from "../_components/ui";
import { RANGES, pickRange } from "../_components/range";

export const metadata: Metadata = { title: "People · Attendance / Hours" };

interface Row { member_id: string; name: string; role: string; subteams: string[] | null; hours: number; days: number; sessions: number; avg_stay: number | null; last_seen: string | null; auto_closed: number }

export default async function PeoplePage({ searchParams }: { searchParams: Promise<{ range?: string; from?: string; to?: string; who?: string }> }) {
  const ctx = await requireAtt("/portal/attendance/people", ["see_history", "metrics"]);
  const q = await searchParams;
  const sb = await createClient();
  const [seasons, settings] = await Promise.all([getSeasons(sb), getSettings(sb)]);
  const r = pickRange(q, currentSeason(seasons));
  const { data, error } = await sb.rpc("att_people_stats", { p_from: r.from, p_to: r.to });
  const all = (data ?? []) as Row[];
  const who = q.who === "adults" ? "adults" : q.who === "all" ? "all" : "students";
  const rows = all.filter((x) => who === "all" || (who === "students" ? x.role === "student" : x.role !== "student"));
  const link = (o: Record<string, string>) => `/portal/attendance/people?${new URLSearchParams({ range: r.key === "custom" ? "season" : r.key, who, ...o })}`;
  return (
    <main className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHead eyebrowText="ATT · People" title="People">
        Hours per person for {r.label.toLowerCase()}. Open someone to see each session{ctx.can("edit_sessions") ? " and fix it" : ""}.
      </PageHead>
      <AttNav active="people" ctx={ctx} />
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Choices active={r.key} items={RANGES.map((x) => ({ ...x, href: link({ range: x.key }) }))} />
        <Choices active={who} items={[{ key: "students", label: "Students", href: link({ who: "students" }) }, { key: "adults", label: "Adults", href: link({ who: "adults" }) }, { key: "all", label: "Everyone", href: link({ who: "all" }) }]} />
        <a className="text-sm text-[color:var(--p-accent)] hover:underline" href={`/portal/attendance/export?from=${r.from}&to=${r.to}`}>Download CSV</a>
      </div>
      {error && <p className="mt-3 text-sm text-[color:var(--p-error-text)]">{error.message}</p>}
      <div className="mt-4 overflow-x-auto">
        <table className={table}>
          <thead><tr>
            <th className={th}>Name</th><th className={th}>Subteam</th><th className={`${th} text-right`}>Hours</th><th className={`${th} text-right`}>Days</th>
            <th className={`${th} text-right`}>Avg stay</th><th className={th}>Last seen</th><th className={th} />
          </tr></thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.member_id}>
                <td className={td}><Link href={`/portal/attendance/people/${x.member_id}`} className="font-semibold hover:underline">{x.name}</Link></td>
                <td className={`${td} ${muted}`}>{x.subteams?.join(", ")}</td>
                <td className={`${td} text-right font-mono tabular-nums`}>{hours(x.hours, settings.hours_format)}</td>
                <td className={`${td} text-right tabular-nums`}>{x.days}</td>
                <td className={`${td} text-right tabular-nums`}>{x.avg_stay != null ? hours(x.avg_stay, settings.hours_format) : "–"}</td>
                <td className={td}>{x.last_seen ? dayLabel(x.last_seen) : <span className={muted}>never</span>}</td>
                <td className={td}>{x.auto_closed > 0 && <Pill tone="warn">{x.auto_closed} forgot to check out</Pill>}{x.days === 0 && <Pill tone="bad">no visits</Pill>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
