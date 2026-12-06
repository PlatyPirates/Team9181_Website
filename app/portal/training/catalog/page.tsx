import type { Metadata } from "next";
import { createClient } from "@/utils/supabase/server";
import { loadModules, myProgress, requireTrn } from "@/lib/training-server";
import { AREAS, LEVELS } from "@/lib/training";
import { coverUrls, sectionCounts } from "../_components/data";
import { Empty, ModuleCard, PageHead, TrnNav, btnGhost, inputBase, muted } from "../_components/ui";

export const metadata: Metadata = { title: "Catalog · Training" };

type SP = { q?: string; area?: string; level?: string; status?: string };

export default async function Catalog({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireTrn("/portal/training/catalog");
  const sp = await searchParams;
  const sb = await createClient();
  const [mods, progress] = await Promise.all([loadModules(sb, { status: ["published"] }), myProgress(sb, ctx.me.id)]);
  const q = (sp.q ?? "").trim().toLowerCase();
  const shown = mods.filter((m) => {
    if (sp.area && !m.areas.includes(sp.area)) return false;
    if (sp.level && m.level !== sp.level) return false;
    const p = progress.get(m.id);
    if (sp.status === "not_started" && p) return false;
    if (sp.status === "in_progress" && p?.status !== "in_progress") return false;
    if (sp.status === "completed" && p?.status !== "completed") return false;
    if (q && !`${m.title} ${m.summary ?? ""} ${m.tags.join(" ")}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const [covers, counts] = await Promise.all([coverUrls(sb, shown), sectionCounts(sb, shown)]);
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
          </select>
        )}
        <button type="submit" className={btnGhost}>Filter</button>
        {filtered && <a href="/portal/training/catalog" className={`text-sm ${muted}`}>Clear</a>}
      </form>

      <p className={`mt-4 text-sm ${muted}`}>{shown.length} of {mods.length} modules</p>
      {shown.length ? (
        <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((m) => <ModuleCard key={m.id} m={m} p={ctx.can("take") ? progress.get(m.id) : undefined} cover={covers[m.id]} sections={counts[m.id]} />)}
        </div>
      ) : <div className="mt-3"><Empty>{mods.length ? "Nothing matches those filters." : "No modules are published yet."}</Empty></div>}
    </main>
  );
}
