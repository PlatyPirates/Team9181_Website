import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import {
  cashOnHand, loadFlows, myCharges, pendingRequests, requireFin, seasonTotals, seasonsFrom, type MyCharge,
} from "@/lib/finance-server";
import { buildSankey, carryIn, type SankeyNode } from "@/lib/finance-sankey";
import {
  EXPENSE_STATUS, MONTHS, buildBudgetRows, money, seasonLabel, shortDate, todayCT, type Flow,
} from "@/lib/finance";
import SeasonPicker from "@/app/portal/sponsors/_components/SeasonPicker";
import Sankey from "./_components/Sankey";
import { subsNeedingAttention } from "./subscriptions/_data";
import { BudgetBars, RunwayChart, TrendChart } from "./_components/charts";
import {
  Empty, FinNav, PageHead, StatusPill, Tile, btnCta, btnGhost, btnSmall, faint, linkCls, muted, panel, sectionTitle,
} from "./_components/ui";

export const metadata: Metadata = { title: "Finances" };

type SP = { season?: string; open?: string; pledged?: string; inkind?: string };

export default async function FinancesHome({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireFin("/portal/finances");
  const sp = await searchParams;
  const sb = await createClient();
  const today = todayCT();
  const mine = await myCharges(ctx);

  if (!ctx.can("view_summary")) {
    const { data: reqs } = await sb.from("fin_expenses").select("id, spent_on, description, amount, status").eq("requested_by", ctx.me.id).order("created_at", { ascending: false }).limit(20);
    return (
      <main className="mx-auto max-w-[1400px] px-6 py-10">
        <PageHead eyebrowText="FIN · Finances" title="Finances"
          actions={ctx.can("submit_expense") ? <Link href="/portal/purchases/new" className={btnCta}>+ Ask for a purchase or reimbursement</Link> : null} />
        <FeesCard charges={mine} />
        {!!reqs?.length && (
          <section className="mt-8">
            <h2 className={sectionTitle}>Your requests</h2>
            <ul className="mt-3 grid gap-2">
              {reqs.map((r) => (
                <li key={r.id} className={`${panel} flex flex-wrap items-center gap-3`}>
                  <span className="font-mono text-xs">{shortDate(r.spent_on as string, true)}</span>
                  <span className="min-w-0 flex-1">{r.description as string}</span>
                  <span className="font-mono tabular-nums">{money(Number(r.amount))}</span>
                  <StatusPill label={EXPENSE_STATUS[r.status as string]?.label ?? (r.status as string)} color={EXPENSE_STATUS[r.status as string]?.color ?? "#64748b"} />
                </li>
              ))}
            </ul>
          </section>
        )}
        {!mine.length && !reqs?.length && (
          <div className="mt-8"><Empty>There&apos;s nothing here for you yet. Fees billed to you or your student show up here.</Empty></div>
        )}
      </main>
    );
  }

  const [flows, pending, subsDue, budgetRes] = await Promise.all([
    loadFlows(),
    pendingRequests(ctx),
    subsNeedingAttention(ctx, sb),
    sb.from("fin_budget_lines").select("season, category_id, amount"),
  ]);
  const seasons = seasonsFrom(flows, ctx.currentSeason, (budgetRes.data ?? []).map((b) => b.season as string));
  const season = sp.season && seasons.includes(sp.season) ? sp.season : ctx.currentSeason;
  const pledged = sp.pledged === "1";
  const inkind = sp.inkind === "1";
  const open = new Set((sp.open ?? "").split(",").filter(Boolean));
  const detail = ctx.can("view_detail");

  const data = buildSankey(flows, ctx.tree, ctx.funds, { season, pledged, inkind, open, minShare: ctx.settings.sankey_min_share, detail });
  const carry = carryIn(flows, season);
  const totals = seasonTotals(flows, season, carry);
  const cash = cashOnHand(flows);
  const budget = new Map((budgetRes.data ?? []).filter((b) => b.season === season).map((b) => [b.category_id as string, Number(b.amount)]));
  const outRows = buildBudgetRows(ctx.tree, "out", budget, totals.byCategory, totals.byCategoryPledged, { hideEmpty: true });
  const inRows = buildBudgetRows(ctx.tree, "in", budget, totals.byCategory, totals.byCategoryPledged, { hideEmpty: true });
  const budgetOut = outRows.reduce((s, r) => s + (r.budget ?? 0), 0);
  const budgetIn = inRows.reduce((s, r) => s + (r.budget ?? 0), 0);
  const goal = budgetIn || ctx.settings.season_goal || 0;

  // ---- links for the Sankey
  const url = (over: Partial<Record<keyof SP, string | null>>) => {
    const p = new URLSearchParams();
    const cur: Record<string, string | null> = { season: season === ctx.currentSeason ? null : season, open: [...open].join(",") || null, pledged: pledged ? "1" : null, inkind: inkind ? "1" : null };
    for (const [k, v] of Object.entries({ ...cur, ...over })) if (v) p.set(k, v);
    const q = p.toString();
    return `/portal/finances${q ? `?${q}` : ""}#sankey`;
  };
  const toggle = (key: string) => {
    const next = new Set(open);
    if (next.has(key)) {
      next.delete(key);
      // closing a group also closes what's under it
      for (const id of ctx.tree.byId.has(key) ? ctx.tree.subtree(key) : []) next.delete(id);
    } else next.add(key);
    return url({ open: [...next].join(",") || null });
  };
  const hrefFor = (n: SankeyNode): string | null => {
    if (n.expandable && n.toggleKey) return toggle(n.toggleKey);
    if (!detail) return null;
    if (n.categoryId && (n.kind === "spend" || n.kind === "source")) return `/portal/finances/ledger?season=${season}&cat=${n.categoryId}`;
    if (n.kind === "fund") return `/portal/finances/ledger?season=${season}&fund=${n.id.slice(5)}`;
    return null;
  };

  // ---- runway
  const startMonth = ctx.settings.season_start_month;
  const seasonYear = parseInt(season.slice(0, 4), 10);
  const monthKeys = Array.from({ length: 12 }, (_, i) => {
    const m = ((startMonth - 1 + i) % 12) + 1;
    const y = seasonYear + (startMonth - 1 + i >= 12 ? 1 : 0);
    return `${y}-${String(m).padStart(2, "0")}-01`;
  });
  const nowKey = `${today.slice(0, 7)}-01`;
  const nowIndex = monthKeys.indexOf(nowKey);
  const seasonOver = today.slice(0, 7) > monthKeys[11]!.slice(0, 7);
  const lastIndex = seasonOver ? 11 : nowIndex;
  const net = (f: Flow) => (f.pledged || f.src === "opening" ? 0 : f.src.startsWith("fund:") ? -f.amount : f.dst.startsWith("fund:") ? f.amount : 0);
  const seasonFlows = flows.filter((f) => f.season === season);
  const undated = seasonFlows.filter((f) => !f.month).reduce((s, f) => s + net(f), 0);
  const actual = monthKeys.map((k, i) => {
    if (lastIndex < 0 || i > lastIndex) return null;
    return carry + undated + seasonFlows.filter((f) => f.month && f.month <= k).reduce((s, f) => s + net(f), 0);
  });
  const nowBal = lastIndex >= 0 ? actual[lastIndex]! : null;
  const projectedEnd = !seasonOver && nowBal != null
    ? nowBal + totals.pledged - totals.committed - Math.max(budgetOut - totals.spent - totals.committed, 0)
    : null;

  // ---- trend (up to 6 seasons with data, oldest first)
  const trendSeasons = Array.from(new Set(flows.filter((f) => f.src !== "opening").map((f) => f.season))).sort().slice(-6);
  const inRoots = ctx.tree.roots("in").filter((c) => c.key !== "in_inkind");
  const streamVals = inRoots.map((r) => ({
    id: r.id, label: r.label, color: r.color,
    values: trendSeasons.map((s) => {
      const t = seasonTotals(flows, s, 0);
      return ctx.tree.subtree(r.id).reduce((a, id) => a + (t.byCategory.get(id) ?? 0), 0);
    }),
  })).filter((s) => s.values.some((v) => v > 0));
  const spentBy = trendSeasons.map((s) => seasonTotals(flows, s, 0).spent);

  // ---- restricted funds this season
  const restricted = ctx.funds.filter((f) => f.restricted && f.season === season && !f.archived_at).map((f) => {
    const key = `fund:${f.id}`;
    const inV = seasonFlows.filter((x) => x.dst === key).reduce((s, x) => s + x.amount, 0);
    const outV = seasonFlows.filter((x) => x.src === key && !x.pledged).reduce((s, x) => s + x.amount, 0);
    return { f, inV, outV };
  });

  const feesTotal = seasonFlows.filter((f) => ctx.tree.byId.get(f.src.slice(4))?.key === "in_fees");
  const feesPaid = feesTotal.filter((f) => !f.pledged).reduce((s, f) => s + f.amount, 0);
  const feesOwed = feesTotal.filter((f) => f.pledged).reduce((s, f) => s + f.amount, 0);

  return (
    <main className="mx-auto max-w-[1400px] px-6 py-10">
      <PageHead
        eyebrowText="FIN · Finances"
        title={`${seasonLabel(season)} season`}
        actions={
          <>
            <SeasonPicker seasons={seasons} value={season} />
            {ctx.can("record") && <Link href="/portal/finances/ledger/new?kind=expense" className={btnCta}>+ Expense</Link>}
            {ctx.can("record") && <Link href="/portal/finances/ledger/new?kind=income" className={btnGhost}>+ Income</Link>}
            {!ctx.can("record") && ctx.can("submit_expense") && <Link href="/portal/purchases/new" className={btnCta}>+ Ask for a purchase or reimbursement</Link>}
          </>
        }
      >
        Where the team&apos;s money came from and where it went. Grants and sponsorships come from Grants &amp; Sponsors, fees from the Fees tab, everything else from the ledger.
      </PageHead>
      <FinNav active="home" can={ctx.can} pending={pending} subsDue={subsDue} />

      <section className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Tile label="Money in" value={money(totals.received)} sub={goal ? `${Math.round((totals.received / goal) * 100)}% of ${money(goal)} ${budgetIn ? "budgeted" : "goal"}` : "No income budget yet"} />
        <Tile label="Spent" value={money(totals.spent)} sub={budgetOut ? `${Math.round((totals.spent / budgetOut) * 100)}% of ${money(budgetOut)} budget` : totals.committed ? `${money(totals.committed)} more approved` : "No spending budget yet"} />
        <Tile label="Cash on hand" value={money(cash)} tone={cash < 0 ? "bad" : undefined} sub="All seasons, today" />
        <Tile label="Promised, not in yet" value={money(totals.pledged)} sub="Awarded grants and sponsorships not received, fees owed" />
        <Tile label="Fees collected" value={feesPaid + feesOwed ? `${Math.round((feesPaid / (feesPaid + feesOwed)) * 100)}%` : "–"} sub={feesPaid + feesOwed ? `${money(feesPaid)} of ${money(feesPaid + feesOwed)}` : "No fees billed"} />
      </section>

      {mine.length > 0 && <FeesCard charges={mine} compact />}

      <section id="sankey" className={`${panel} mt-6`}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className={sectionTitle}>Where the money came from and went</h2>
            <p className={`text-sm ${muted}`}>
              {money(data.totalIn)} in{data.carry > 0 ? ` (with ${money(data.carry)} carried in)` : ""}, {money(data.totalOut)} spent, {money(data.unspent)} unspent.
              {" "}Click a group with ▸ to split it.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Link href={url({ pledged: pledged ? null : "1" })} className={btnSmall} aria-pressed={pledged}>{pledged ? "✓ " : ""}Include promised</Link>
            <Link href={url({ inkind: inkind ? null : "1" })} className={btnSmall} aria-pressed={inkind}>{inkind ? "✓ " : ""}In-kind goods</Link>
            {open.size > 0 && <Link href={url({ open: null })} className={btnSmall}>Collapse all</Link>}
          </div>
        </div>
        <div className="mt-4 text-[color:var(--p-text-muted)]">
          {data.nodes.length ? (
            <Sankey data={data} hrefFor={hrefFor} title={`Cashflow for the ${seasonLabel(season)} season`} />
          ) : (
            <Empty>No money recorded for {seasonLabel(season)} yet. {ctx.can("record") ? <>Add an expense or income, or <Link className={linkCls} href="/portal/finances/import">import a spreadsheet</Link>.</> : null}</Empty>
          )}
        </div>
        {pledged && <p className={`mt-2 text-xs ${faint}`}>Dashed, faded bands are promised money: awarded but not received, fees still owed, and approved expenses not paid yet.</p>}
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className={panel}>
          <div className="flex items-baseline justify-between gap-3">
            <h2 className={sectionTitle}>Spending vs budget</h2>
            <Link href={`/portal/finances/budget${season !== ctx.currentSeason ? `?season=${season}` : ""}`} className={linkCls}>Budget →</Link>
          </div>
          <div className="mt-3">
            {outRows.length ? <BudgetBars rows={outRows} direction="out" /> : <Empty>No budget or spending yet for this season.</Empty>}
          </div>
        </section>
        <section className={panel}>
          <h2 className={sectionTitle}>Cash through the season</h2>
          <p className={`text-sm ${muted}`}>Balance at the end of each month. The dashed line projects the season end from promised money and what&apos;s left in the spending budget.</p>
          <div className="mt-3">
            {lastIndex >= 0 ? (
              <RunwayChart months={monthKeys.map((k) => MONTHS[parseInt(k.slice(5, 7), 10) - 1]!.slice(0, 3))} actual={actual} projectedEnd={projectedEnd} nowIndex={nowIndex} />
            ) : (
              <Empty>This season hasn&apos;t started yet.</Empty>
            )}
          </div>
        </section>
      </div>

      {(inRows.length > 0) && (
        <section className={`${panel} mt-6`}>
          <h2 className={sectionTitle}>Money in vs budget</h2>
          <div className="mt-3"><BudgetBars rows={inRows} direction="in" /></div>
        </section>
      )}

      {restricted.length > 0 && (
        <section className={`${panel} mt-6`}>
          <h2 className={sectionTitle}>Restricted funds</h2>
          <p className={`text-sm ${muted}`}>Grants that can only pay for certain things. Spend them before their date and keep receipts for the report.</p>
          <ul className="mt-3 divide-y divide-[color:var(--p-border)]">
            {restricted.map(({ f, inV, outV }) => {
              const pct = inV ? Math.min(100, (outV / inV) * 100) : 0;
              return (
                <li key={f.id} className="grid gap-2 py-3 sm:grid-cols-[1fr_200px_auto] sm:items-center">
                  <div className="min-w-0">
                    <div className="font-semibold">{f.funding_item_id ? <Link className={linkCls} href={`/portal/sponsors/items/${f.funding_item_id}`}>{f.name}</Link> : f.name}</div>
                    {f.notes && <div className={`truncate text-xs ${muted}`} title={f.notes}>{f.notes}</div>}
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-[color:var(--p-border)]" aria-label={`${Math.round(pct)}% spent`}>
                    <div className="h-full rounded-full bg-[#1f4e86]" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="whitespace-nowrap text-right font-mono text-xs tabular-nums">
                    {money(outV)} of {money(inV)}
                    {f.spend_by && <span className={`block ${f.spend_by < today && outV < inV ? "text-[color:var(--p-error-text)]" : muted}`}>spend by {shortDate(f.spend_by, true)}</span>}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {trendSeasons.length > 1 && (
        <section className={`${panel} mt-6`}>
          <h2 className={sectionTitle}>Season over season</h2>
          <p className={`text-sm ${muted}`}>Money received by source, with a line for what was spent.</p>
          <div className="mt-3"><TrendChart seasons={trendSeasons} streams={streamVals} spent={spentBy} /></div>
        </section>
      )}
    </main>
  );
}

function FeesCard({ charges, compact }: { charges: MyCharge[]; compact?: boolean }) {
  if (!charges.length) return null;
  const owed = charges.reduce((s, c) => s + c.owed, 0);
  const students = new Set(charges.map((c) => c.studentId)).size;
  return (
    <section className={`${panel} mt-6`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className={sectionTitle}>{students > 1 ? "Your family's fees" : "Your fees"}</h2>
        <span className={`font-mono text-sm ${owed ? "font-bold" : muted}`}>{owed ? `${money(owed)} still owed` : "All paid. Thank you!"}</span>
      </div>
      {!compact || owed ? (
        <table className="mt-3 w-full text-sm">
          <thead>
            <tr className="text-left font-mono text-[0.62rem] uppercase tracking-[0.1em] text-[color:var(--p-accent)]">
              {students > 1 && <th className="py-1">Student</th>}
              <th className="py-1">Fee</th><th className="py-1">Due</th>
              <th className="py-1 text-right">Amount</th><th className="py-1 text-right">Paid</th><th className="py-1 text-right">Owed</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[color:var(--p-border)]">
            {charges.map((c) => (
              <tr key={c.id}>
                {students > 1 && <td className="py-1.5">{c.studentName}</td>}
                <td className="py-1.5">{c.schedule} <span className={`text-xs ${faint}`}>{seasonLabel(c.season)}</span></td>
                <td className="py-1.5 font-mono text-xs">{c.dueOn ? shortDate(c.dueOn, true) : "–"}</td>
                <td className="py-1.5 text-right font-mono tabular-nums">{money(c.amountDue - c.waived)}{c.waived > 0 && <span className={`block text-[0.65rem] ${faint}`}>{money(c.waived)} waived</span>}</td>
                <td className="py-1.5 text-right font-mono tabular-nums">{money(c.paid)}</td>
                <td className={`py-1.5 text-right font-mono tabular-nums ${c.owed ? "font-bold" : ""}`}>{money(c.owed)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <p className={`mt-2 text-xs ${muted}`}>Questions about fees or need help paying? Ask the team treasurer or a coach. Waivers are private.</p>
    </section>
  );
}
