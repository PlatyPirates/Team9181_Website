import type { Metadata } from "next";
import { createClient } from "@/utils/supabase/server";
import { currentSeason, dayStartIso, getSeasons, getSettings, requireAtt, sumHours, weekStart } from "@/lib/attendance-server";
import { SESSION_COLS, addDays, counts, hours, todayYmd, type SessionRow } from "@/lib/attendance";
import { AttNav } from "../_components/nav";
import { SessionTable } from "../_components/sessions";
import Link from "next/link";
import { Choices, PageHead, Stat, btnCta, muted, sectionTitle } from "../_components/ui";
import { PinCard, PrefsCard } from "./Prefs";

export const metadata: Metadata = { title: "My hours · Attendance / Hours" };

export default async function MyHours({ searchParams }: { searchParams: Promise<{ who?: string; range?: string }> }) {
  const ctx = await requireAtt("/portal/attendance/me");
  const q = await searchParams;
  const sb = await createClient();
  const student = ctx.students.find((s) => s.id === q.who) ?? (!ctx.can("use") ? ctx.students[0] : undefined);
  const who = student?.id ?? ctx.me.id;
  const self = who === ctx.me.id;
  const [settings, seasons] = await Promise.all([getSettings(sb), getSeasons(sb)]);
  const season = currentSeason(seasons);
  const today = todayYmd();
  const range = q.range === "all" ? "all" : q.range === "30" ? "30" : "season";
  const from = range === "all" ? "2000-01-01" : range === "30" ? addDays(today, -30) : season?.starts_on ?? addDays(today, -90);
  const [{ data }, { data: prefs }, { data: notif }] = await Promise.all([
    sb.from("att_sessions").select(SESSION_COLS).eq("member_id", who).gte("started_at", dayStartIso(from)).order("started_at", { ascending: false }).limit(500),
    self ? sb.rpc("att_my_prefs") : Promise.resolve({ data: null }),
    self ? sb.from("notification_prefs").select("att_email, att_push").eq("user_id", ctx.me.id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const rows = (data ?? []) as SessionRow[];
  const monday = dayStartIso(weekStart(today));
  const total = sumHours(rows, settings.online_rate);
  const week = sumHours(rows.filter((r) => r.started_at >= monday), settings.online_rate);
  const days = new Set(rows.filter((r) => counts(r)).map((r) => new Date(r.started_at).toLocaleDateString("en-CA", { timeZone: "America/Chicago" }))).size;
  const p = (prefs ?? {}) as { hide_from_board?: boolean; has_pin?: boolean; auto_scan?: boolean; auto_in?: boolean; auto_out?: boolean; can_quiet?: boolean; quiet?: boolean };
  const base = `/portal/attendance/me?${student ? `who=${student.id}&` : ""}range=`;

  return (
    <main className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHead eyebrowText="ATT · Hours" title={self ? "My hours" : `${student?.name}'s hours`}>
        {self ? "Every check-in you've made. Something wrong? Use Edit on that row to change the times and what you did together. Forgot one? Add a time entry." : "Your student's check-ins. Only they can ask to fix a time."}
      </PageHead>
      <AttNav active="me" ctx={ctx} />
      {ctx.students.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
          <span className={muted}>Showing:</span>
          <Choices active={who} items={[
            ...(ctx.can("use") ? [{ key: ctx.me.id, label: "Me", href: "/portal/attendance/me" }] : []),
            ...ctx.students.map((s) => ({ key: s.id, label: s.name, href: `/portal/attendance/me?who=${s.id}` })),
          ]} />
        </div>
      )}
      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        <Stat label={range === "all" ? "All time" : range === "30" ? "Last 30 days" : season?.name ?? "This season"} value={hours(total, settings.hours_format)} sub={`${days} day${days === 1 ? "" : "s"}`} />
        <Stat label="This week" value={hours(week, settings.hours_format)} sub="Since Monday" />
        <Stat label="Average visit" value={hours(days ? total / Math.max(1, rows.filter((r) => r.ended_at && counts(r)).length) : 0, settings.hours_format)} />
      </div>
      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className={sectionTitle}>Sessions</h2>
            <div className="flex items-center gap-3">
              <Choices active={range} items={[
                { key: "season", label: "Season", href: `${base}season` },
                { key: "30", label: "30 days", href: `${base}30` },
                { key: "all", label: "All", href: `${base}all` },
              ]} />
              {self && <a href={`/portal/attendance/export?me=1&from=${from}`} className="text-sm text-[color:var(--p-accent)] hover:underline">CSV</a>}
              {self && ctx.can("use") && <Link href="/portal/attendance/fix?kind=missing" className={btnCta}>+ Add a time entry</Link>}
            </div>
          </div>
          <SessionTable rows={rows} fixLinks={self && ctx.can("use")} fmt={settings.hours_format} deletable={self ? "own" : undefined} />
        </section>
        {self && ctx.can("use") && (
          <aside className="space-y-4">
            <PinCard hasPin={!!p.has_pin} />
            <PrefsCard canHide={ctx.can("hide_board")} hidden={!!p.hide_from_board} auto={p.auto_scan ? { in: !!p.auto_in, out: !!p.auto_out } : null} quiet={p.can_quiet ? !!p.quiet : null}
              email={(notif as { att_email?: boolean } | null)?.att_email !== false} push={(notif as { att_push?: boolean } | null)?.att_push !== false} />
          </aside>
        )}
      </div>
    </main>
  );
}
