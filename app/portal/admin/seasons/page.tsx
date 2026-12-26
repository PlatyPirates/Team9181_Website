import type { Metadata } from "next";
import Link from "next/link";
import { requireLead } from "@/lib/auth";
import SeasonSettings from "./Sections";

export const metadata: Metadata = { title: "Seasonal themes · Admin" };

/** Lead-only: which seasonal themes members can switch on, and when (migration 0051). */
export default async function SeasonsPage({ searchParams }: { searchParams: Promise<{ key?: string; done?: string; error?: string }> }) {
  await requireLead("/portal/admin/seasons");
  const saved = await searchParams;
  return (
    <main className="mx-auto max-w-[1200px] px-4 py-10 sm:px-6">
      <Link href="/portal/admin" className="font-mono text-xs uppercase tracking-[0.14em] text-[color:var(--p-accent)] no-underline">← Admin</Link>
      <h1 className="mt-1 font-display text-4xl font-extrabold text-[color:var(--p-text)]">Seasonal themes</h1>
      <p className="mt-3 max-w-3xl text-[color:var(--p-text-muted)]">
        During a holiday season, members see an extra button next to the portal&apos;s theme switch that turns on a
        festive version of their theme. It only shows between the dates below, and only for seasons that are switched on
        here. Each member decides for themselves whether to use it, and can turn it off again at any time.
      </p>
      <p className="mt-2 max-w-3xl text-[color:var(--p-text-muted)]">
        <strong className="text-[color:var(--p-text)]">Show on the public website</strong> puts the season&apos;s decorations
        (snow, garland, the forest along the bottom) on team9181.org for every visitor between the same dates. Visitors get
        a button to hide them.
      </p>
      <div className="mt-8"><SeasonSettings saved={saved} back="admin" /></div>
    </main>
  );
}
