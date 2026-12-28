import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { currentSeason, getBoard, getBoards, getSeasons, getSettings, requireAtt, weekStart, dayStartIso, sumHours } from "@/lib/attendance-server";
import { signPhotos, shownPhotoPath } from "@/lib/profile-server";
import { awayLabel, timeLabel, hours, isStudent, todayYmd, addDays, type DeckRow, type MeetingWindow } from "@/lib/attendance";
import { datesLabel, roundOf } from "@/lib/attendance-boards";
import type { NeedsNote } from "./_components/track";
import type { AvatarConfig } from "@/lib/profile";
import { CheckCard } from "./_components/live";
import { BoardList } from "./_components/board";
import { AttNav } from "./_components/nav";
import { PageHead, panel, sectionTitle, muted, linkCls } from "./_components/ui";

export const metadata: Metadata = { title: "Attendance / Hours" };

export default async function AttendanceHome() {
  const ctx = await requireAtt("/portal/attendance");
  const { me } = ctx;
  const sb = await createClient();
  const today = todayYmd();
  const monday = weekStart(today);
  const [{ data: deck }, settings, seasons, boards, { data: prof }, { data: week }, { data: awayToday }, { data: myAway }, { count: myPending }, { data: win }, { data: notes }] = await Promise.all([
    sb.rpc("att_on_deck"),
    getSettings(sb),
    getSeasons(sb),
    getBoards(sb),
    sb.from("profiles").select("avatar_config, avatar_mode, photo_path, photo_status, preferred_name").eq("id", me.id).maybeSingle(),
    sb.from("att_sessions").select("started_at, ended_at, online, excluded, kind, review").eq("member_id", me.id).gte("started_at", dayStartIso(monday)),
    sb.rpc("att_away_between", { p_from: dayStartIso(today), p_to: dayStartIso(addDays(today, 1)) }),
    sb.from("att_away").select("id, kind, occurrence_start, date_from, date_to").eq("member_id", me.id)
      .or(`occurrence_start.gte.${dayStartIso(today)},date_to.gte.${today}`).order("occurrence_start", { nullsFirst: false }).limit(3),
    sb.from("att_fix_requests").select("id", { count: "exact", head: true }).eq("member_id", me.id).eq("status", "pending"),
    sb.rpc("att_my_window"),
    sb.from("att_sessions").select("id, started_at, ended_at, note, review, review_note").eq("member_id", me.id).eq("kind", "tracked")
      .in("review", ["needs_note", "declined"]).not("ended_at", "is", null).order("started_at", { ascending: false }).limit(10),
  ]);
  const rows = (deck ?? []) as DeckRow[];
  const season = currentSeason(seasons);
  // Leads tick which leaderboards show here: the season, any of the others, or several.
  const shown = [
    ...(season && settings.home_season ? [{ id: "season", name: season.name, from: season.starts_on, to: season.ends_on }] : []),
    ...boards.filter((b) => b.on_home).map((b) => { const r = roundOf(b, today); return { id: b.id, name: b.name, from: r.from, to: r.to as string | null }; }),
  ];
  const tops = await Promise.all(shown.map(async (b) => {
    const [students, adults] = await Promise.all([getBoard(b.from, b.to, "students", null), getBoard(b.from, b.to, "adults", null)]);
    return { ...b, students, adults };
  }));
  const photoPath = prof ? shownPhotoPath(prof as Parameters<typeof shownPhotoPath>[0]) : null;
  const photoUrl = photoPath ? (await signPhotos([photoPath]))[photoPath] ?? null : null;
  const away = (awayToday ?? []) as { id: string; member_id: string; name: string; kind: string; at_time: string | null }[];
  const onlineToday = away.some((a) => a.member_id === me.id && a.kind === "online");
  const weekHours = sumHours((week ?? []) as never, settings.online_rate);
  const name = (prof?.preferred_name as string) || me.full_name || me.username;

  return (
    <main className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHead eyebrowText="ATT · Attendance / Hours" title="Attendance / Hours">
        Check in at meetings, or track hours you put in outside them. Everyone can see who&apos;s on deck.
      </PageHead>
      <AttNav active="home" ctx={ctx} />

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          {ctx.can("use") ? (
            <CheckCard
              me={{ id: me.id, name, avatar: (prof?.avatar_config as AvatarConfig | null) ?? null, photoUrl, isStudent: isStudent(me.role) }}
              deck={rows}
              canOthers={ctx.can("check_others")}
              kioskOnly={settings.student_kiosk_only}
              onlineToday={onlineToday}
              meeting={(win as MeetingWindow | null) ?? null}
              photoMode={settings.track_photo}
              needsNote={(notes ?? []) as NeedsNote[]}
              fmt={settings.hours_format}
            />
          ) : (
            <section className={panel}>
              <p className={muted}>You can see your students&apos; hours under <Link className={linkCls} href="/portal/attendance/me">My students</Link>.</p>
            </section>
          )}
        </div>

        <aside className="min-w-0 space-y-4">
          {ctx.can("use") && (
            <section className={panel}>
              <h2 className={sectionTitle}>This week</h2>
              <div className="mt-1 font-display text-3xl font-extrabold tabular-nums text-[color:var(--p-text)]">{hours(weekHours, settings.hours_format)}</div>
              <p className={`text-xs ${muted}`}>Since Monday. Tracked hours count once approved.</p>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <Link className={linkCls} href="/portal/attendance/me">My hours</Link>
                <Link className={linkCls} href="/portal/attendance/fix">Fix a time</Link>
                <Link className={linkCls} href="/portal/attendance/away">I&apos;ll be away</Link>
              </div>
              {!!myPending && (
                <p className="mt-2 text-sm text-[color:var(--p-text-muted)]">
                  {myPending} time fix{myPending === 1 ? "" : "es"} waiting. <Link className={linkCls} href="/portal/attendance/requests">See</Link>
                </p>
              )}
              {(myAway ?? []).length > 0 && (
                <p className="mt-2 text-xs text-[color:var(--p-text-faint)]">
                  Your next notice: {awayLabel((myAway![0] as { kind: string }).kind)}{" "}
                  {(myAway![0] as { occurrence_start: string | null; date_from: string | null }).occurrence_start
                    ? new Date((myAway![0] as { occurrence_start: string }).occurrence_start).toLocaleDateString("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric" })
                    : (myAway![0] as { date_from: string }).date_from}
                </p>
              )}
            </section>
          )}

          {away.length > 0 && (
            <section className={panel}>
              <h2 className={sectionTitle}>Away today</h2>
              <ul className="mt-2 space-y-1 text-sm">
                {away.map((a) => (
                  <li key={a.id} className="flex justify-between gap-2">
                    <span className="text-[color:var(--p-text)]">{a.name}</span>
                    <span className={muted}>{awayLabel(a.kind)}{a.at_time ? ` · ${timeLabel(a.at_time)}` : ""}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {tops.map((b) => (
            <section key={b.id} className={panel}>
              <div className="flex items-baseline justify-between gap-3">
                <h2 className={`${sectionTitle} min-w-0 wrap-anywhere`}>{b.name}</h2>
                <Link className={`shrink-0 text-sm ${linkCls}`} href={`/portal/attendance/board?range=${b.id}`} aria-label={`All of ${b.name}`}>All →</Link>
              </div>
              <p className={`text-xs ${muted}`}>Hours, {datesLabel(b.from, b.to, today)}</p>
              <h3 className="mb-1 mt-3 font-mono text-[0.62rem] uppercase tracking-[0.14em] text-[color:var(--p-text-muted)]">Students</h3>
              <BoardList rows={b.students} meId={me.id} limit={5} showDays={false} fmt={settings.hours_format} />
              <h3 className="mb-1 mt-4 font-mono text-[0.62rem] uppercase tracking-[0.14em] text-[color:var(--p-text-muted)]">Mentors &amp; volunteers</h3>
              <BoardList rows={b.adults} meId={me.id} limit={3} showDays={false} fmt={settings.hours_format} />
            </section>
          ))}
        </aside>
      </div>
    </main>
  );
}
