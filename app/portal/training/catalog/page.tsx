import type { Metadata } from "next";
import { createClient } from "@/utils/supabase/server";
import { loadModules, myProgress, requireTrn } from "@/lib/training-server";
import Link from "next/link";
import { AREAS, LEVELS, type TrackRow } from "@/lib/training";
import { coverUrls, sectionCounts } from "../_components/data";
import { AreaChip, Empty, ModuleCard, PageHead, btnGhost, inputBase, muted, sectionTitle } from "../_components/ui";
import { TrnNav } from "../_components/nav";

export const metadata: Metadata = { title: "Catalog · Training" };

type SP = { q?: string; area?: string; level?: string; status?: string };

export default async function Catalog({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireTrn("/portal/training/catalog");
  const sp = await searchParams;
  const sb = await createClient();
  const [mods, progress, { data: tr }, { data: tItems }, { data: asg }] = await Promise.all([
    loadModules(sb, { status: ["published"] }), myProgress(sb, ctx.me.id),
    sb.from("trn_tracks").select("*").eq("status", "published").order("title"),
    sb.from("trn_track_items").select("track_id, module_id, required"),
    sb.rpc("trn_assigned_to", { uid: ctx.me.id }),
  ]);
  const myAsg = ((asg ?? []) as { module_id: string | null; track_id: string | null; status: string }[]).filter((a) => a.status !== "completed");
  const assignedIds = new Set([
    ...myAsg.map((a) => a.module_id).filter(Boolean) as string[],
    ...(tItems ?? []).filter((i) => myAsg.some((a) => a.track_id === i.track_id)).map((i) => i.module_id as string),
  ]);
  const tracks = ((tr ?? []) as TrackRow[]).filter((t) => !sp.area || t.areas.includes(sp.area));
  const trackInfo = (id: string) => {
    const req = (tItems ?? []).filter((i) => i.track_id === id && i.required);
    return { total: req.length, done: req.filter((i) => progress.get(i.module_id as string)?.status === "completed").length };
  };
  const q = (sp.q ?? "").trim().toLowerCase();
  const shown = mods.filter((m) => {
    if (sp.area && !m.areas.includes(sp.area)) return false;
    if (sp.level && m.level !== sp.level) return false;
    const p = progress.get(m.id);
    if (sp.status === "not_started" && p) return false;
    if (sp.status === "in_progress" && p?.status !== "in_progress" && p?.status !== "ready") return false;
    if (sp.status === "completed" && p?.status !== "completed") return false;
    if (sp.status === "assigned" && !assignedIds.has(m.id)) return false;
    if (q && !`${m.title} ${m.summary ?? ""} ${m.tags.join(" ")}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const covers = await coverUrls(sb, shown);
  const counts = sectionCounts(shown);
  const areasInUse = AREAS.filter((a) => mods.some((m) => m.areas.includes(a.value)));
  const filtered = !!(q || sp.area || sp.level || sp.status);

  return (
    <main className="mx-auto max-w-[1200px] px-6 py-10">
      <PageHead eyebrowText="TRN · Catalog" title="Catalog">Every published module. Filter by area or level, or search by name and tag.</PageHead>
      <TrnNav active="catalog" ctx={ctx} />

      <form className="mt-5 flex flex-wrap items-end gap-2" role="search">
        <input name="q" defaultValue={sp.q ?? ""} placeholder="Search modules" className={`${inputBase} min-w-[220px] flex-1`} aria-label="Search" />
        <select name="area" defaultValue={sp.area ?? ""} className={inputBase} aria-label="Area">
          <option value="">All areas</option>
          {areasInUse.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
        </select>
        <select name="level" defaultValue={sp.level ?? ""} className={inputBase} aria-label="Level">
          <option value="">Any level</option>
          {LEVELS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
        </select>
        {ctx.can("take") && (
          <select name="status" defaultValue={sp.status ?? ""} className={inputBase} aria-label="My status">
            <option value="">Any status</option>
            <option value="not_started">Not started</option>
            <option value="in_progress">In progress</option>
            <option value="completed">Completed</option>
            <option value="assigned">Assigned to me</option>
          </select>
        )}
        <button type="submit" className={btnGhost}>Filter</button>
        {filtered && <a href="/portal/training/catalog" className={`text-sm ${muted}`}>Clear</a>}
      </form>

      {tracks.length > 0 && !q && !sp.level && !sp.status && (
        <section className="mt-6">
          <h2 className={sectionTitle}>Tracks</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {tracks.map((t) => {
              const i = trackInfo(t.id);
              return (
                <Link key={t.id} href={`/portal/training/t/${t.slug}`}
                  className="portal-surface block rounded-xl border-2 border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] p-3 no-underline hover:border-[color:var(--p-cta-bg)]">
                  <div className="flex flex-wrap gap-1">{t.areas.map((a) => <AreaChip key={a} area={a} />)}</div>
                  <div className="mt-1 font-semibold text-[color:var(--p-text)]">🧭 {t.title}</div>
                  {t.summary && <p className="line-clamp-2 text-sm text-[color:var(--p-text-muted)]">{t.summary}</p>}
                  <p className="mt-1 text-xs text-[color:var(--p-text-muted)]">{ctx.can("take") ? `${i.done} of ${i.total} done` : `${i.total} modules`}{t.sequential ? " · step by step" : ""}</p>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      <p className={`mt-4 text-sm ${muted}`}>{shown.length} of {mods.length} modules</p>
      {shown.length ? (
        <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((m) => <ModuleCard key={m.id} m={m} p={ctx.can("take") ? progress.get(m.id) : undefined} cover={covers[m.id]} sections={counts[m.id]} />)}
        </div>
      ) : <div className="mt-3"><Empty>{mods.length ? "Nothing matches those filters." : "No modules are published yet."}</Empty></div>}
    </main>
  );
}
