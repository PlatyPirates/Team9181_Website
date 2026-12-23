import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { pendingRequests, requireFin } from "@/lib/finance-server";
import { seasonLabel, shortDate } from "@/lib/finance";
import { GIFT_LISTINGS, money, type GiftListing } from "@/lib/purchases";
import { Empty, FinNav, PageHead, Tile, faint, linkCls, muted, panel } from "../_components/ui";

export const metadata: Metadata = { title: "Gifts · Finances" };

interface Giver {
  user_id: string; name: string; gifts: number; total: number; this_season: number; last_on: string | null;
  listing: GiftListing | null; display_name: string | null;
}

export default async function GiftsPage() {
  const ctx = await requireFin("/portal/finances/gifts", "view_detail");
  const sb = await createClient();
  const [{ data, error }, { data: s }, { data: seeAll }, pending] = await Promise.all([
    sb.rpc("pur_gift_totals"),
    sb.from("pur_settings").select("gift_sponsor_at").maybeSingle(),
    sb.rpc("pur_can", { want: "view_all" }),
    pendingRequests(ctx),
  ]);
  if (error) throw new Error(error.message);
  const rows = ((data ?? []) as Giver[]).map((g) => ({ ...g, total: Number(g.total), this_season: Number(g.this_season) }));
  const at = Number(s?.gift_sponsor_at ?? 1000);
  const sum = (k: "total" | "this_season") => rows.reduce((n, g) => n + g[k], 0);

  return (
    <main className="mx-auto max-w-[1400px] px-6 py-10">
      <PageHead eyebrowText="FIN · Gifts" title="Gifts from members">
        Things people bought for the team and didn&apos;t ask to be paid back for. They don&apos;t touch cash or budgets; on the Sankey they&apos;re under In-kind goods.
      </PageHead>
      <FinNav active="gifts" can={ctx.can} pending={pending} />

      <section className="mt-6 grid gap-3 sm:grid-cols-3">
        <Tile label={`Given in ${seasonLabel(ctx.currentSeason)}`} value={money(sum("this_season"))} />
        <Tile label="Given, all seasons" value={money(sum("total"))} />
        <Tile label="Reached the sponsor amount" value={rows.filter((g) => g.total >= at).length} sub={`${money(at)} in total, set in Purchases settings`} />
      </section>

      {rows.length ? (
        <div className={`${panel} mt-6 overflow-x-auto`}>
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b border-[color:var(--p-border-strong)] text-left font-mono text-[0.62rem] uppercase tracking-[0.1em] text-[color:var(--p-accent)]">
                <th className="py-2 pr-3">Person</th><th className="py-2 pr-3 text-right">Gifts</th><th className="py-2 pr-3 text-right">This season</th>
                <th className="py-2 pr-3 text-right">Total</th><th className="py-2 pr-3">Last gift</th><th className="py-2">Sponsor listing</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((g) => (
                <tr key={g.user_id} className="border-b border-[color:var(--p-border)] align-top">
                  <td className="py-2 pr-3">{seeAll ? <Link href={`/portal/purchases/table?season=all&status=gifted&who=${g.user_id}`} className={linkCls}>{g.name}</Link> : g.name}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{g.gifts}</td>
                  <td className="py-2 pr-3 text-right font-mono tabular-nums">{money(g.this_season)}</td>
                  <td className="py-2 pr-3 text-right font-mono font-semibold tabular-nums">{money(g.total)}</td>
                  <td className="py-2 pr-3">{g.last_on ? shortDate(g.last_on, true) : "–"}</td>
                  <td className="py-2">
                    {g.listing ? GIFT_LISTINGS[g.listing] : g.total >= at ? "Can be listed, hasn't answered" : <span className={faint}>{money(at - g.total)} to go</span>}
                    {g.display_name && (g.listing === "asked" || g.listing === "published") && <span className={`block text-xs ${muted}`}>as {g.display_name}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <div className="mt-6"><Empty>No gifts recorded yet. They show up here once a purchase marked as a gift has its receipt confirmed.</Empty></div>}
    </main>
  );
}
