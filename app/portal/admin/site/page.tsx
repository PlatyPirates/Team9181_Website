import type { Metadata } from "next";
import Link from "next/link";
import { requireLead } from "@/lib/auth";
import { createClient } from "@/utils/supabase/server";
import CronSchedule, { type CronScheduleRow } from "../../calendar/settings/CronSchedule";
import CpuBudget from "../../calendar/settings/CpuBudget";
import PublicCache from "../../calendar/settings/PublicCache";
import CalendarViewOnly from "../../calendar/settings/CalendarViewOnly";

export const metadata: Metadata = { title: "Site & server usage · Admin" };

/** Lead-only: everything that controls how much server time the website uses. */
export default async function SiteSettingsPage() {
  await requireLead("/portal/admin/site");
  const sb = await createClient();
  const { data } = await sb.from("cron_schedule").select("every_minutes, start_hour, end_hour, last_call_at, last_manual_at").maybeSingle();
  const cron = (data as CronScheduleRow | null) ?? null;
  return (
    <main className="mx-auto max-w-[1200px] px-6 py-10">
      <Link href="/portal/admin" className="font-mono text-xs uppercase tracking-[0.14em] text-[color:var(--p-accent)] no-underline">← Admin</Link>
      <h1 className="mt-1 font-display text-4xl font-extrabold text-[color:var(--p-text)]">Site &amp; server usage</h1>
      <p className="mt-3 max-w-3xl text-[color:var(--p-text-muted)]">
        The website runs on Vercel&apos;s free plan, which allows about 4 hours of server time a month. These settings keep
        it inside that: a daily budget with an automatic low-power mode, how often the background job runs, how long
        the public calendar is cached, and a switch that makes the calendar view-only.
      </p>
      <div className="mt-8 grid gap-6">
        <CpuBudget />
        <CronSchedule row={cron} />
        <PublicCache />
        <CalendarViewOnly />
      </div>
    </main>
  );
}
