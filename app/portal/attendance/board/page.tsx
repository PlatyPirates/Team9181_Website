import type { Metadata } from "next";
import { createClient } from "@/utils/supabase/server";
import { currentSeason, getBoard, getSeasons, getSettings, requireAtt, weekStart } from "@/lib/attendance-server";
import { addDays, hours, todayYmd, ymdLabel } from "@/lib/attendance";
import { SUBTEAMS } from "@/lib/profile";
import { AttNav } from "../_components/nav";
import { BoardList, HoursLegend } from "../_components/board";
import { Choices, PageHead, muted, panel, sectionTitle } from "../_components/ui";

export const metadata: Metadata = { title: "Hours · Attendance / Hours" };

export default async function BoardPage({ searchParams }: { searchParams: Promise<{ board?: string; range?: string; season?: string; subteam?: string }> }) {
  const ctx = await requireAtt("/portal/attendance/board");
  const q = await searchParams;
  const sb = await createClient();
  const [seasons, settings] = await Promise.all([getSeasons(sb), getSettings(sb)]);
  const board = q.board === "adults" ? "adults" : "students";
  const range = q.range === "week" || q.range === "month" ? q.range : "season";
  const season = seasons.find((s) => s.id === q.season) ?? currentSeason(seasons);
  const subteam = SUBTEAMS.includes(q.subteam as never) ? (q.subteam as string) : null;
  const today = todayYmd();
  const from = range === "week" ? weekStart(today) : range === "month" ? `${today.slice(0, 8)}01` : season?.starts_on ?? addDays(today, -90);
  const to = range === "season" ? season?.ends_on ?? null : null;
  const rows = await getBoard(from, to, board, subteam);
  const total = rows.reduce((n, r) => n + r.hours, 0);
  const link = (o: Record<string, string | null | undefined>) => {
    const p = new URLSearchParams();
    const v = { board, range, season: q.season, subteam, ...o };
    Object.entries(v).forEach(([k, x]) => { if (x) p.set(k, x); });
    return `/portal/attendance/board?${p}`;
  };

  return (
    <main className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHead eyebrowText="ATT · Hours" title="Hours">
        All hours: shop meetings, tracked hours and team events, {range === "season" && season ? `since ${ymdLabel(season.starts_on)} (${season.name})` : range === "week" ? "this week" : "this month"}. Updates every few minutes.
      </PageHead>
      <AttNav active="board" ctx={ctx} />
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Choices active={board} items={[
          { key: "students", label: "Students", href: link({ board: "students" }) },
          { key: "adults", label: "Mentors & volunteers", href: link({ board: "adults" }) },
        ]} />
        <Choices active={range} items={[
          { key: "week", label: "Week", href: link({ range: "week" }) },
          { key: "month", label: "Month", href: link({ range: "month" }) },
          { key: "season", label: "Season", href: link({ range: "season" }) },
        ]} />
        {range === "season" && seasons.length > 1 && (
          <Choices active={season?.id ?? ""} items={seasons.slice(0, 4).map((s) => ({ key: s.id, label: s.name, href: link({ season: s.id }) }))} />
        )}
      </div>
      {board === "students" && (
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          <span className={muted}>Subteam:</span>
          <Choices active={subteam ?? "all"} items={[{ key: "all", label: "All", href: link({ subteam: null }) }, ...SUBTEAMS.map((s) => ({ key: s, label: s, href: link({ subteam: s }) }))]} />
        </div>
      )}
      <section className={`${panel} mt-5`}>
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className={sectionTitle}>{board === "students" ? "Students" : "Mentors & volunteers"}</h2>
          <span className={`text-sm ${muted}`}>{rows.length} people · {hours(total, settings.hours_format)} together</span>
        </div>
        <div className="mb-3"><HoursLegend /></div>
        <BoardList rows={rows} meId={ctx.me.id} fmt={settings.hours_format} split />
        {board === "adults" && <p className={`mt-3 text-xs ${muted}`}>Mentors and volunteers can leave the board in My hours → Settings.</p>}
      </section>
    </main>
  );
}
