import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { loadFlows, pendingRequests, requireFin, seasonTotals, seasonsFrom } from "@/lib/finance-server";
import { nextSeason, prevSeason, seasonLabel, type Category } from "@/lib/finance";
import { carryIn } from "@/lib/finance-sankey";
import SeasonPicker from "@/app/portal/sponsors/_components/SeasonPicker";
import BudgetEditor, { type EditRow } from "./BudgetEditor";
import { FinNav, PageHead, linkCls, muted } from "../_components/ui";

export const metadata: Metadata = { title: "Budget · Finances" };

export default async function BudgetPage({ searchParams }: { searchParams: Promise<{ season?: string }> }) {
  const ctx = await requireFin("/portal/finances/budget", "view_summary");
  const sp = await searchParams;
  const sb = await createClient();
  const [flows, pending, { data: lines }] = await Promise.all([
    loadFlows(), pendingRequests(ctx), sb.from("fin_budget_lines").select("season, category_id, amount"),
  ]);
  const seasons = seasonsFrom(flows, ctx.currentSeason, [nextSeason(ctx.currentSeason), ...(lines ?? []).map((l) => l.season as string)]);
  // Offer every season back to 2023–24 so history can be filled in.
  for (let s = ctx.currentSeason; s >= "2023-24"; s = prevSeason(s)) if (!seasons.includes(s)) seasons.push(s);
  seasons.sort().reverse();
  const season = sp.season && seasons.includes(sp.season) ? sp.season : ctx.currentSeason;
  const last = prevSeason(season);
  const budgetFor = (s: string) => new Map((lines ?? []).filter((l) => l.season === s).map((l) => [l.category_id as string, Number(l.amount)]));
  const now = budgetFor(season), before = budgetFor(last);
  const tNow = seasonTotals(flows, season, carryIn(flows, season));
  const tLast = seasonTotals(flows, last, 0);
  const actual = (t: typeof tNow, id: string) => ctx.tree.subtree(id).reduce((s, c) => s + (t.byCategory.get(c) ?? 0), 0);

  const rows: EditRow[] = [];
  const walk = (list: Category[], depth: number) => {
    for (const c of list) {
      if (c.key === "in_inkind" || c.key === "in_uncat" || c.key === "out_uncat") continue;
      rows.push({
        id: c.id, parentId: c.parent_id, label: c.label, depth, direction: c.direction, color: ctx.tree.root(c.id)?.color ?? c.color,
        budget: now.get(c.id) ?? null, lastBudget: before.get(c.id) ?? null, lastActual: actual(tLast, c.id), actual: actual(tNow, c.id),
      });
      walk(ctx.tree.children(c.id), depth + 1);
    }
  };
  walk(ctx.tree.roots("in"), 0);
  walk(ctx.tree.roots("out"), 0);

  return (
    <main className="mx-auto max-w-[1100px] px-6 py-10">
      <PageHead eyebrowText="FIN · Budget" title={`${seasonLabel(season)} budget`}
        actions={<SeasonPicker seasons={seasons} value={season} />}>
        Plan what the season should bring in and spend, by category. Start from last season, then adjust.
        {ctx.can("manage_budget") && <> Need another category or subcategory? Add it in <Link className={linkCls} href="/portal/finances/admin/settings#categories">Settings</Link>.</>}
      </PageHead>
      <FinNav active="budget" can={ctx.can} pending={pending} />
      <p className={`mt-4 text-sm ${muted}`}>
        &ldquo;So far&rdquo; counts money received and paid. Grants and sponsorships count once they&apos;re marked received in Grants &amp; Sponsors.
        To bring in an old budget from a spreadsheet, use <Link className={linkCls} href="/portal/finances/import?type=budget">Import</Link>.
      </p>
      <div className="mt-4">
        <BudgetEditor key={season} season={season} lastSeason={last} rows={rows} canEdit={ctx.can("manage_budget")} />
      </div>
    </main>
  );
}
