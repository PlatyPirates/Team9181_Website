import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { requireFunding, loadList, pendingCounts, seasonsInUse } from "@/lib/funding-server";
import { todayCT } from "@/lib/funding";
import SeasonPicker from "../_components/SeasonPicker";
import { PageHead, SponsorsNav, btnCta } from "../_components/ui";
import ItemsView, { type SavedView } from "./ItemsView";

export const metadata: Metadata = { title: "Opportunities · Grants & Sponsors" };

export default async function ItemsPage({ searchParams }: { searchParams: Promise<{ season?: string }> }) {
  const ctx = await requireFunding("/portal/sponsors/items");
  if (!ctx.can("view")) redirect("/portal/sponsors");
  const sp = await searchParams;
  const sb = await createClient();
  const [seasons, counts, views] = await Promise.all([
    seasonsInUse(ctx),
    pendingCounts(ctx),
    sb.from("funding_saved_views").select("id, owner_id, name, query, shared").order("name"),
  ]);
  const season = sp.season === "all" || (sp.season && seasons.includes(sp.season)) ? sp.season! : ctx.currentSeason;
  const items = await loadList(ctx, { season });
  const people = new Map<string, string>();
  for (const i of items) for (const a of i.assignees) people.set(a.id, a.name);
  const saved: SavedView[] = (views.data ?? []).map((v) => ({
    id: v.id as string, name: v.name as string, query: v.query as string, shared: v.shared as boolean, mine: v.owner_id === ctx.me.id,
  }));

  return (
    <main className="mx-auto max-w-[1400px] px-6 py-10">
      <PageHead
        eyebrowText="GRN · Grants & Sponsors"
        title="Opportunities"
        actions={
          <>
            <SeasonPicker seasons={seasons} value={season} allowAll />
            {(ctx.can("create") || ctx.can("suggest")) && (
              <Link href={`/portal/sponsors/items/new${season !== ctx.currentSeason && season !== "all" ? `?season=${season}` : ""}`} className={btnCta}>{ctx.can("create") ? "+ New" : "+ Suggest"}</Link>
            )}
          </>
        }
      >
        Every grant, sponsorship and in-kind ask. Switch between status blocks and a sortable table; filters stay in the address so you can share a view.
      </PageHead>
      <SponsorsNav active="items" can={ctx.can} pending={counts.suggestions + counts.requests + counts.listings} />
      <Suspense>
        <ItemsView
          items={items}
          today={todayCT()}
          meId={ctx.me.id}
          amounts={ctx.can("view_amounts")}
          statuses={ctx.statuses.map((s) => ({ key: s.key, label: s.label, grp: s.grp }))}
          people={[...people].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))}
          savedViews={saved}
          canShare={ctx.can("settings")}
          canExport={ctx.can("export")}
          season={season}
        />
      </Suspense>
    </main>
  );
}
