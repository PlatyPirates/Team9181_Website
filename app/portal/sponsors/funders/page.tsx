import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { requireFunding, loadList, pendingCounts, peopleNames, signPaths } from "@/lib/funding-server";
import { FUNDER_KIND_LABEL, money, seasonLabel } from "@/lib/funding";
import { FunderLogo, PageHead, SponsorsNav, faint, inputBase, muted, panel } from "../_components/ui";
import NewFunderForm from "./NewFunderForm";

export const metadata: Metadata = { title: "Funders · Grants & Sponsors" };

export default async function FundersPage({ searchParams }: { searchParams: Promise<{ q?: string; archived?: string }> }) {
  const ctx = await requireFunding("/portal/sponsors/funders");
  if (!ctx.can("view")) redirect("/portal/sponsors");
  const sp = await searchParams;
  const sb = await createClient();
  let q = sb.from("funders").select("id, name, kind, logo_path, owner_id, relationship, show_on_site, site_tier, archived_at").order("name");
  if (sp.archived !== "1") q = q.is("archived_at", null);
  const [{ data }, items, counts] = await Promise.all([q, loadList(ctx, { season: "all", includeArchived: false }), pendingCounts(ctx)]);
  const funders = (data ?? []).filter((f) => !sp.q || (f.name as string).toLowerCase().includes(sp.q.toLowerCase()));
  const [names, logos] = await Promise.all([
    peopleNames(sb, funders.map((f) => f.owner_id as string | null)),
    signPaths(sb, funders.map((f) => f.logo_path as string | null)),
  ]);
  const stats = new Map<string, { n: number; last: string; got: number; won: number; decided: number }>();
  for (const i of items) {
    const s = stats.get(i.funder.id) ?? { n: 0, last: "", got: 0, won: 0, decided: 0 };
    s.n++;
    if (i.season > s.last) s.last = i.season;
    s.got += i.awarded ?? 0;
    if (i.decision === "awarded" || i.decision === "partial" || i.grp === "won") s.won++;
    if (i.decision || i.grp === "won") s.decided++;
    stats.set(i.funder.id, s);
  }
  const amounts = ctx.can("view_amounts");

  return (
    <main className="mx-auto max-w-[1200px] px-6 py-10">
      <PageHead eyebrowText="GRN · Grants & Sponsors" title="Funders">
        Every organization we&apos;ve asked, kept across years. Open one to see contacts and every past ask.
      </PageHead>
      <SponsorsNav active="funders" can={ctx.can} pending={counts.suggestions + counts.requests + counts.listings} />

      <form className="mt-6 flex flex-wrap items-center gap-2" action="/portal/sponsors/funders">
        <input name="q" defaultValue={sp.q ?? ""} placeholder="Search funders" aria-label="Search funders"
          className={`${inputBase} min-w-[220px] flex-1`} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="archived" value="1" defaultChecked={sp.archived === "1"} /> Show archived</label>
        <button className="rounded border border-[color:var(--p-border-strong)] px-3 py-1.5 text-sm">Search</button>
      </form>

      <div className="portal-surface mt-4 overflow-x-auto rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)]">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className={`border-b border-[color:var(--p-border-strong)] text-left font-mono text-[0.64rem] uppercase tracking-[0.08em] ${muted}`}>
              <th className="px-3 py-2 font-normal">Funder</th>
              <th className="px-3 py-2 font-normal">Type</th>
              <th className="px-3 py-2 font-normal">Records</th>
              <th className="px-3 py-2 font-normal">Last season</th>
              {amounts && <th className="px-3 py-2 text-right font-normal">Received (all time)</th>}
              <th className="px-3 py-2 font-normal">Won</th>
              <th className="px-3 py-2 font-normal">Relationship</th>
              <th className="px-3 py-2 font-normal">Owner</th>
            </tr>
          </thead>
          <tbody>
            {funders.length === 0 && <tr><td colSpan={8} className={`px-3 py-6 text-center ${muted}`}>No funders yet.</td></tr>}
            {funders.map((f) => {
              const s = stats.get(f.id as string);
              return (
                <tr key={f.id as string} className="border-b border-[color:var(--p-border)] last:border-0 hover:bg-[color:var(--p-hint-bg)]">
                  <td className="px-3 py-2">
                    <Link href={`/portal/sponsors/funders/${f.id}`} className="flex items-center gap-2.5 font-semibold hover:underline">
                      <FunderLogo name={f.name as string} url={f.logo_path ? logos[f.logo_path as string] ?? null : null} size={30} />
                      {f.name as string}
                      {f.archived_at ? <span className={`text-xs font-normal ${faint}`}>(archived)</span> : null}
                    </Link>
                  </td>
                  <td className={`px-3 py-2 ${muted}`}>{FUNDER_KIND_LABEL[f.kind as string]}</td>
                  <td className="px-3 py-2 font-mono tabular-nums">{s?.n ?? 0}</td>
                  <td className="px-3 py-2 font-mono text-xs">{s?.last ? seasonLabel(s.last) : "–"}</td>
                  {amounts && <td className="px-3 py-2 text-right font-mono tabular-nums">{s?.got ? money(s.got) : "–"}</td>}
                  <td className="px-3 py-2 font-mono text-xs">{s?.decided ? `${s.won} of ${s.decided}` : "–"}</td>
                  <td className="px-3 py-2 capitalize">{(f.relationship as string) ?? <span className={faint}>–</span>}</td>
                  <td className={`px-3 py-2 ${muted}`}>{f.owner_id ? names[f.owner_id as string] : "–"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {(ctx.can("manage_funders") || ctx.can("create")) && (
        <section className={`${panel} mt-6 max-w-2xl`}>
          <h2 className="font-display text-[color:var(--p-text)] text-lg font-bold">Add a funder</h2>
          <div className="mt-3"><NewFunderForm /></div>
        </section>
      )}
    </main>
  );
}
