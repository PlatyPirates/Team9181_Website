import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { canSeeOthers, canWrite, loadModules, myProgress, requireTrn } from "@/lib/training-server";
import { shortDate } from "@/lib/training";
import { coverUrls, sectionCounts } from "./_components/data";
import { Empty, ModuleCard, PageHead, TrnNav, btnCta, btnGhost, muted, panel, sectionTitle } from "./_components/ui";

export const metadata: Metadata = { title: "Training" };

export default async function TrainingHome() {
  const ctx = await requireTrn("/portal/training");
  if (!ctx.can("take")) redirect(canSeeOthers(ctx) ? "/portal/training/progress" : canWrite(ctx) ? "/portal/training/manage" : "/portal/training/catalog");
  const sb = await createClient();
  const [mods, progress] = await Promise.all([loadModules(sb, { status: ["published"] }), myProgress(sb, ctx.me.id)]);
  const [covers, counts] = await Promise.all([coverUrls(sb, mods), sectionCounts(sb, mods)]);

  const inProgress = mods.filter((m) => progress.get(m.id)?.status === "in_progress")
    .sort((a, b) => (progress.get(b.id)!.last_seen_at).localeCompare(progress.get(a.id)!.last_seen_at));
  const completed = mods.filter((m) => progress.get(m.id)?.status === "completed")
    .sort((a, b) => (progress.get(b.id)!.completed_at ?? "").localeCompare(progress.get(a.id)!.completed_at ?? ""));
  const done = new Set(completed.map((m) => m.id));
  const next = mods.filter((m) => !progress.has(m.id))
    .sort((a, b) => Number(b.prereqs.every((p) => done.has(p))) - Number(a.prereqs.every((p) => done.has(p)))
      || (b.published_at ?? "").localeCompare(a.published_at ?? ""))
    .slice(0, 6);
  const cont = inProgress[0];
  const contP = cont ? progress.get(cont.id) : null;
  const totalSecs = Array.from(progress.values()).reduce((s, p) => s + p.seconds_spent, 0);

  return (
    <main className="mx-auto max-w-[1200px] px-6 py-10">
      <PageHead eyebrowText="TRN · Training" title="Training"
        actions={canWrite(ctx) ? <Link href="/portal/training/manage" className={btnGhost}>Write a module</Link> : undefined}>
        Learn the shop, the code and the robot at your own pace. Pick up where you left off any time.
      </PageHead>
      <TrnNav active="home" ctx={ctx} />

      {cont && contP && (
        <section className={`${panel} mt-6 flex flex-wrap items-center justify-between gap-4`}>
          <div className="min-w-0">
            <span className="font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">Continue</span>
            <div className="font-display text-2xl font-bold text-[color:var(--p-text)]">{cont.title}</div>
            <div className={`text-sm ${muted}`}>
              {contP.sections_viewed.length} of {counts[cont.id] ?? "?"} sections · last opened {shortDate(contP.last_seen_at)}
            </div>
          </div>
          <Link href={`/portal/training/m/${cont.slug}`} className={btnCta}>Resume</Link>
        </section>
      )}

      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        <div className={panel}><div className={`text-xs ${muted}`}>Completed</div><div className="font-display text-3xl font-bold text-[color:var(--p-text)]">{completed.length}</div></div>
        <div className={panel}><div className={`text-xs ${muted}`}>In progress</div><div className="font-display text-3xl font-bold text-[color:var(--p-text)]">{inProgress.length}</div></div>
        <div className={panel}><div className={`text-xs ${muted}`}>Time spent</div><div className="font-display text-3xl font-bold text-[color:var(--p-text)]">{Math.round(totalSecs / 60)} min</div></div>
      </div>

      {inProgress.length > 1 && (
        <section className="mt-8">
          <h2 className={sectionTitle}>In progress</h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {inProgress.slice(1).map((m) => <ModuleCard key={m.id} m={m} p={progress.get(m.id)} cover={covers[m.id]} sections={counts[m.id]} />)}
          </div>
        </section>
      )}

      <section className="mt-8">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className={sectionTitle}>Up next</h2>
          <Link href="/portal/training/catalog" className="text-sm text-[color:var(--p-accent)]">See all modules →</Link>
        </div>
        {next.length ? (
          <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {next.map((m) => <ModuleCard key={m.id} m={m} cover={covers[m.id]} sections={counts[m.id]} />)}
          </div>
        ) : <div className="mt-3"><Empty>{mods.length ? "You've started everything published so far. Nice work." : "No modules are published yet."}</Empty></div>}
      </section>

      {completed.length > 0 && (
        <section className="mt-8">
          <h2 className={sectionTitle}>Completed</h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {completed.slice(0, 9).map((m) => <ModuleCard key={m.id} m={m} p={progress.get(m.id)} cover={covers[m.id]} sections={counts[m.id]} />)}
          </div>
          {completed.length > 9 && <Link href="/portal/training/progress/me" className="mt-3 inline-block text-sm text-[color:var(--p-accent)]">All {completed.length} completed →</Link>}
        </section>
      )}
    </main>
  );
}
