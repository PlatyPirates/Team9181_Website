import type { Metadata } from "next";
import Link from "next/link";
import { DateTime } from "luxon";
import { requireLead } from "@/lib/auth";
import { createClient } from "@/utils/supabase/server";
import { CAL_TZ } from "@/lib/calendar/types";
import { btnGhost, card, hintBox, muted } from "../../calendar/styles";
import { saveMonitorForm, testAlertForm } from "./actions";

export const metadata: Metadata = { title: "Uptime & outages · Admin" };

interface Monitor { enabled: boolean; alerts: boolean; last_check_at: string | null; last_ok: boolean | null; email_at: string | null; email_status: string | null; alert_skip?: string[] }
interface Lead { id: string; full_name: string | null; username: string; email: string | null }
interface Incident { id: number; started_at: string; ended_at: string | null; reason: string }
interface Day { day: string; checks: number; fails: number }

const DAYS = 90;
const central = (iso: string) => DateTime.fromISO(iso).setZone(CAL_TZ);

function duration(from: string, to: string | null, now: DateTime) {
  const mins = Math.max(1, Math.round((to ? DateTime.fromISO(to) : now).diff(DateTime.fromISO(from), "minutes").minutes));
  if (mins < 60) return `${mins} min`;
  if (mins < 1440) return `${Math.floor(mins / 60)} h ${mins % 60} min`;
  return `${Math.floor(mins / 1440)} d ${Math.floor((mins % 1440) / 60)} h`;
}

function uptime(days: Day[], since: string) {
  const d = days.filter((x) => x.day >= since);
  const checks = d.reduce((n, x) => n + x.checks, 0);
  if (!checks) return "–";
  const fails = d.reduce((n, x) => n + x.fails, 0);
  // Round down, so any missed check shows as less than 100%.
  return `${(Math.floor((1 - fails / checks) * 10000) / 100).toFixed(fails ? 2 : 0)}%`;
}

/** Lead-only: is the website up, when was it down, and who gets told. Checked from Supabase (migration 0045). */
export default async function UptimePage({ searchParams }: { searchParams: Promise<{ done?: string; error?: string }> }) {
  await requireLead("/portal/admin/uptime");
  const { done, error } = await searchParams;
  const sb = await createClient();
  const now = DateTime.now().setZone(CAL_TZ);
  const first = now.minus({ days: DAYS - 1 }).toISODate()!;
  const [{ data: m }, { data: inc }, { data: dayRows }, { data: leadRows }] = await Promise.all([
    sb.from("site_monitor").select("*").maybeSingle(),
    sb.from("site_incidents").select("id, started_at, ended_at, reason").order("started_at", { ascending: false }).limit(100),
    sb.from("site_check_days").select("day, checks, fails").gte("day", first).order("day"),
    sb.from("profiles").select("id, full_name, username, email").eq("role", "lead").eq("status", "active").order("full_name"),
  ]);
  const monitor = m as Monitor | null;
  const incidents = (inc ?? []) as Incident[];
  const leads = (leadRows ?? []) as Lead[];
  const days = (dayRows ?? []) as Day[];
  const byDay = new Map(days.map((d) => [d.day, d]));
  const open = incidents.find((i) => !i.ended_at);
  const stale = !!monitor?.last_check_at && now.diff(DateTime.fromISO(monitor.last_check_at), "minutes").minutes > 10;

  const status = !monitor?.enabled ? "Monitoring is paused"
    : !monitor.last_check_at ? "Waiting for the first check"
    : stale ? "Checks have stopped"
    : open ? "The website is down"
    : monitor.last_ok ? "The website is up" : "Missed one check, trying again";
  const dot = monitor?.enabled && monitor.last_check_at && !stale
    ? open ? "bg-red-600" : monitor.last_ok ? "bg-green-600" : "bg-amber-500"
    : "bg-gray-400";

  return (
    <main className="mx-auto max-w-[1200px] px-6 py-10">
      <Link href="/portal/admin" className="font-mono text-xs uppercase tracking-[0.14em] text-[color:var(--p-accent)] no-underline">← Admin</Link>
      <h1 className="mt-1 font-display text-4xl font-extrabold text-[color:var(--p-text)]">Uptime &amp; outages</h1>
      <p className="mt-3 max-w-3xl text-[color:var(--p-text-muted)]">
        Supabase checks the live website every 2 minutes. If two checks in a row fail, the people picked
        below get an email, and another when it&apos;s back.
      </p>
      {error && <p role="alert" className="mt-4 rounded-lg border border-[color:var(--p-error-border)] bg-[color:var(--p-error-bg)] px-4 py-3 text-sm text-[color:var(--p-error-text)]">{error}</p>}
      {done && <p role="status" className={`mt-4 ${hintBox}`}>{done === "test" ? "Test requested. It should reach your inbox within a minute." : "Saved."}</p>}

      {!monitor ? (
        <p className={`mt-8 ${hintBox}`}>Run migration 0045_site_monitor.sql in Supabase to turn this on.</p>
      ) : (
        <div className="mt-8 grid gap-6">
          <section className={`${card} p-5`}>
            <div className="flex items-center gap-3">
              <span aria-hidden="true" className={`h-3 w-3 rounded-full ${dot}`} />
              <h2 className="font-display text-xl font-extrabold text-[color:var(--p-text)]">{status}</h2>
            </div>
            <p className={`mt-2 text-sm ${muted}`}>
              {open && monitor.enabled && <>{open.reason} Down for {duration(open.started_at, null, now)}. </>}
              {monitor.last_check_at && <>Last check {central(monitor.last_check_at).toFormat("ccc, LLL d, h:mm a")}.</>}
              {stale && monitor.enabled && <> Look at the site-monitor job in Supabase (Integrations, then Cron).</>}
            </p>
            <dl className="mt-5 grid grid-cols-3 gap-4">
              {[7, 30, DAYS].map((n) => (
                <div key={n}>
                  <dt className={`text-xs ${muted}`}>Last {n} days</dt>
                  <dd className="font-display text-2xl font-extrabold text-[color:var(--p-text)]">{uptime(days, now.minus({ days: n - 1 }).toISODate()!)}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-5 flex h-10 gap-px sm:gap-0.5" role="img" aria-label={`Daily uptime for the last ${DAYS} days. Outages are listed below.`}>
              {Array.from({ length: DAYS }, (_, i) => {
                const dt = now.minus({ days: DAYS - 1 - i });
                const d = byDay.get(dt.toISODate()!);
                const tone = !d ? "bg-gray-400/30" : !d.fails ? "bg-green-600" : d.fails / d.checks < 0.05 ? "bg-amber-500" : "bg-red-600";
                return <span key={i} className={`min-w-0 flex-1 rounded-sm ${tone}`} title={`${dt.toFormat("LLL d")}: ${!d ? "no checks" : d.fails ? `${d.fails} of ${d.checks} checks failed` : "no problems"}`} />;
              })}
            </div>
            <p className={`mt-2 text-xs ${muted}`}>Green: no failed checks. Amber: under 5% failed. Red: 5% or more. Gray: not checked.</p>
          </section>

          <section className={`${card} p-5`}>
            <h2 className="font-display text-xl font-extrabold text-[color:var(--p-text)]">Outages</h2>
            {!incidents.length ? (
              <p className={`mt-3 text-sm ${muted}`}>None recorded.</p>
            ) : (
              <ul className="mt-3 divide-y divide-[color:var(--p-border)]">
                {incidents.map((i) => (
                  <li key={i.id} className="grid gap-1 py-3 text-sm sm:grid-cols-[220px_120px_1fr] sm:gap-4">
                    <span className="text-[color:var(--p-text)]">{central(i.started_at).toFormat("ccc, LLL d yyyy, h:mm a")}</span>
                    <span className="font-semibold text-[color:var(--p-text)]">{duration(i.started_at, i.ended_at, now)}{!i.ended_at && " so far"}</span>
                    <span className={muted}>{i.reason}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={`${card} p-5`}>
            <h2 className="font-display text-xl font-extrabold text-[color:var(--p-text)]">Alerts</h2>
            <form action={saveMonitorForm} className="mt-4 grid gap-3 text-sm text-[color:var(--p-text)]">
              <label className="flex items-center gap-2"><input type="checkbox" name="enabled" defaultChecked={monitor.enabled} /> Check the website every 2 minutes</label>
              <label className="flex items-center gap-2"><input type="checkbox" name="alerts" defaultChecked={monitor.alerts} /> Send outage emails</label>
              {monitor.alert_skip ? (
                <fieldset className="mt-2 grid gap-2">
                  <legend className="mb-2 font-semibold">Who gets them</legend>
                  {leads.map((l) => (
                    <label key={l.id} className="flex items-start gap-2">
                      {l.email && <input type="hidden" name="listed" value={l.id} />}
                      <input type="checkbox" name="to" value={l.id} className="mt-1" disabled={!l.email} defaultChecked={!!l.email && !monitor.alert_skip!.includes(l.id)} />
                      <span className="min-w-0 break-words">{l.full_name || l.username} <span className={muted}>{l.email || "no email address"}</span></span>
                    </label>
                  ))}
                  <p className={`text-xs ${muted}`}>New coaches and team admins are included until you uncheck them.</p>
                </fieldset>
              ) : (
                <p className={hintBox}>Run migration 0047_outage_recipients.sql in Supabase to choose who gets them. Until then, every coach and team admin does.</p>
              )}
              <div><button className={btnGhost}>Save</button></div>
            </form>
            <form action={testAlertForm} className="mt-5 flex flex-wrap items-center gap-3 text-sm">
              <button className={btnGhost}>Send me a test email</button>
              {monitor.email_at && <span className={muted}>Last alert email {central(monitor.email_at).toFormat("LLL d, h:mm a")}: {monitor.email_status}</span>}
            </form>
          </section>
        </div>
      )}
    </main>
  );
}
