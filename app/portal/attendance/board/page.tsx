import type { Metadata } from "next";
import { createClient } from "@/utils/supabase/server";
import { currentSeason, getBoard, getBoards, getSeasons, getSettings, requireAtt } from "@/lib/attendance-server";
import { addDays, hours, todayYmd } from "@/lib/attendance";
import { datesLabel, EVERY_MONTH, EVERY_WEEK, repeatLabel, roundOf } from "@/lib/attendance-boards";
import { SUBTEAMS } from "@/lib/profile";
import { AttNav } from "../_components/nav";
import { BoardList, HoursLegend } from "../_components/board";
import { btnSmall, Choices, PageHead, muted, panel, sectionTitle } from "../_components/ui";

export const metadata: Metadata = { title: "Hours · Attendance / Hours" };

export default async function BoardPage({ searchParams }: { searchParams: Promise<{ board?: string; range?: string; round?: string; season?: string; subteam?: string }> }) {
  const ctx = await requireAtt("/portal/attendance/board");
  const q = await searchParams;
  const sb = await createClient();
  const [seasons, boards, settings] = await Promise.all([getSeasons(sb), getBoards(sb), getSettings(sb)]);
  const board = q.board === "adults" ? "adults" : "students";
  const extra = boards.find((b) => b.id === q.range);
  const range = extra ? extra.id : q.range === "week" || q.range === "month" ? q.range : "season";
  const schedule = extra ?? (range === "week" ? EVERY_WEEK : range === "month" ? EVERY_MONTH : null);
  const season = seasons.find((s) => s.id === q.season) ?? currentSeason(seasons);
  const subteam = SUBTEAMS.includes(q.subteam as never) ? (q.subteam as string) : null;
  const today = todayYmd();
  const round = schedule ? roundOf(schedule, today, q.round ? Number(q.round) : null) : null;
  const from = round?.from ?? season?.starts_on ?? addDays(today, -90);
  const to = round ? round.to : season?.ends_on ?? null;
  const name = extra?.name ?? (range === "week" ? "Week" : range === "month" ? "Month" : season?.name ?? "Last 90 days");
  const when = from > today ? "starts soon" : to && to < today ? "final" : null;
  const rows = await getBoard(from, to, board, subteam);
  const total = rows.reduce((n, r) => n + r.hours, 0);
  const link = (o: Record<string, string | null | undefined>) => {
    const p = new URLSearchParams();
    const v = { board, range, round: round && round.index !== round.latest ? String(round.index) : null, season: q.season, subteam, ...o };
    Object.entries(v).forEach(([k, x]) => { if (x) p.set(k, x); });
    return `/portal/attendance/board?${p}`;
  };

  return (
    <main className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHead eyebrowText="ATT · Hours" title="Hours">
        All hours: shop meetings, tracked hours and team events. Updates every few minutes.
      </PageHead>
      <AttNav active="board" ctx={ctx} />
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Choices active={board} items={[
          { key: "students", label: "Students", href: link({ board: "students" }) },
          { key: "adults", label: "Mentors & volunteers", href: link({ board: "adults" }) },
        ]} />
        <Choices active={range} items={[
          { key: "week", label: "Week", href: link({ range: "week", round: null }) },
          { key: "month", label: "Month", href: link({ range: "month", round: null }) },
          { key: "season", label: "Season", href: link({ range: "season", round: null }) },
          ...boards.map((b) => ({ key: b.id, label: b.name, href: link({ range: b.id, round: null }) })),
        ]} />
        {range === "season" && seasons.length > 1 && (
          <Choices active={season?.id ?? ""} items={seasons.map((s) => ({ key: s.id, label: s.name, href: link({ season: s.id }) }))} />
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-[color:var(--p-text)]">
        {schedule?.every && round && round.index > 0 && <a className={btnSmall} href={link({ round: String(round.index - 1) })}>← Earlier</a>}
        <span>
          <b>{name}</b> · {datesLabel(from, to, today)}
          <span className={muted}>{when ? ` · ${when}` : ""}{extra?.every ? ` · repeats ${repeatLabel(extra)}` : ""}</span>
        </span>
        {round && round.index < round.latest && <a className={btnSmall} href={link({ round: round.index + 1 === round.latest ? null : String(round.index + 1) })}>Later →</a>}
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
          <span className={`text-sm ${muted}`}>{rows.length} {rows.length === 1 ? "person" : "people"} · {hours(total, settings.hours_format)} together</span>
        </div>
        <div className="mb-3"><HoursLegend /></div>
        <BoardList rows={rows} meId={ctx.me.id} fmt={settings.hours_format} split />
        {board === "adults" && <p className={`mt-3 text-xs ${muted}`}>Mentors and volunteers can leave the board in My hours → Settings.</p>}
      </section>
    </main>
  );
}
