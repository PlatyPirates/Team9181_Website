import type { Metadata } from "next";
import Link from "next/link";
import { requireLead } from "@/lib/auth";
import SiteSettings from "./Sections";

export const metadata: Metadata = { title: "Site & server usage · Admin" };

/** Lead-only: everything that controls how much server time the website uses. */
export default async function SiteSettingsPage() {
  await requireLead("/portal/admin/site");
  return (
    <main className="mx-auto max-w-[1200px] px-6 py-10">
      <Link href="/portal/admin" className="font-mono text-xs uppercase tracking-[0.14em] text-[color:var(--p-accent)] no-underline">← Admin</Link>
      <h1 className="mt-1 font-display text-4xl font-extrabold text-[color:var(--p-text)]">Site &amp; server usage</h1>
      <p className="mt-3 max-w-3xl text-[color:var(--p-text-muted)]">
        The website runs on Vercel&apos;s free plan, which allows about 4 hours of server time a month. These settings keep
        it inside that: a daily budget with an automatic low-power mode, how often the background job runs, how long
        the public calendar is cached, and a switch that makes the calendar view-only.
      </p>
      <div className="mt-8"><SiteSettings /></div>
    </main>
  );
}
