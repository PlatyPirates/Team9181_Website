import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { loadFlows, pendingRequests, requireFin, seasonsFrom, signReceipts } from "@/lib/finance-server";
import { EXPENSE_STATUS, money, seasonLabel, shortDate, type ExpenseRow, type IncomeRow } from "@/lib/finance";
import SeasonPicker from "@/app/portal/sponsors/_components/SeasonPicker";
import { CategorizeSelect } from "../_components/client";
import { Empty, FinNav, PageHead, StatusPill, btnCta, btnGhost, btnSmall, faint, inputBase, linkCls, muted } from "../_components/ui";

export const metadata: Metadata = { title: "Ledger · Finances" };

type SP = { season?: string; kind?: string; cat?: string; fund?: string; status?: string; uncat?: string; q?: string };

interface Line {
  key: string; kind: "expense" | "income" | "award"; id: string; date: string | null; what: string; who: string | null;
  categoryId: string | null; categoryLabel: string; fundId: string | null; amount: number; status: string | null;
  receipt: string | null; batch: string | null; href: string | null; pledged?: boolean;
}

export default async function Ledger({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireFin("/portal/finances/ledger", ["view_detail", "record"]);
  const sp = await searchParams;
  const sb = await createClient();
  const flows = await loadFlows();
  const seasons = seasonsFrom(flows, ctx.currentSeason);
  const season = sp.season === "all" ? "all" : sp.season && seasons.includes(sp.season) ? sp.season : ctx.currentSeason;
  const kind = sp.kind === "expense" || sp.kind === "income" || sp.kind === "award" ? sp.kind : "all";
  const catIds = sp.cat && ctx.tree.byId.has(sp.cat) ? ctx.tree.subtree(sp.cat) : null;
  const uncatIds = [ctx.tree.byKey("out_uncat")?.id, ctx.tree.byKey("in_uncat")?.id].filter(Boolean) as string[];
  const canRecord = ctx.can("record");

  let eq = sb.from("fin_expenses").select("*").order("spent_on", { ascending: false }).limit(1000);
  let iq = sb.from("fin_income").select("*").order("received_on", { ascending: false }).limit(1000);
  if (season !== "all") { eq = eq.eq("season", season); iq = iq.eq("season", season); }
  if (catIds) { eq = eq.in("category_id", catIds); iq = iq.in("category_id", catIds); }
  if (sp.uncat === "1") { eq = eq.in("category_id", uncatIds); iq = iq.in("category_id", uncatIds); }
  if (sp.fund) {
    if (sp.fund === "general") { eq = eq.is("fund_id", null); iq = iq.is("fund_id", null); }
    else { eq = eq.eq("fund_id", sp.fund); iq = iq.eq("fund_id", sp.fund); }
  }
  if (sp.status) eq = eq.eq("status", sp.status);
  const [eRes, iRes, aRes, pending, batches] = await Promise.all([
    kind === "all" || kind === "expense" ? eq : Promise.resolve({ data: [] }),
    (kind === "all" || kind === "income") && !sp.status ? iq : Promise.resolve({ data: [] }),
    (kind === "all" || kind === "award") && season !== "all" && !sp.uncat && !sp.status ? sb.rpc("fin_award_rows", { p_season: season }) : Promise.resolve({ data: [] }),
    pendingRequests(ctx),
    canRecord ? sb.from("fin_import_batches").select("id, kind, file_name, row_count, created_at").order("created_at", { ascending: false }).limit(5) : Promise.resolve({ data: [] }),
  ]);
  const exp = (eRes.data ?? []) as ExpenseRow[];
  const inc = (iRes.data ?? []) as IncomeRow[];
  const awards = (aRes.data ?? []) as { item_id: string; kind: string; title: string; funder: string; cash: number | null; received_on: string | null; fund_id: string | null }[];
  const receipts = await signReceipts(sb, exp.map((e) => e.receipt_path));
  const fundName = (id: string | null) => (id ? ctx.funds.find((f) => f.id === id)?.name ?? "Restricted" : "General");
  const streamFor: Record<string, string> = { grant: "in_grant", sponsorship: "in_sponsorship", matching: "in_matching" };

  let lines: Line[] = [
    ...exp.map((e): Line => ({
      key: `e${e.id}`, kind: "expense", id: e.id, date: e.spent_on, what: e.description, who: e.vendor, categoryId: e.category_id,
      categoryLabel: ctx.tree.label(e.category_id, true), fundId: e.fund_id, amount: -Number(e.amount), status: e.status,
      receipt: e.receipt_path ? receipts[e.receipt_path] ?? null : null, batch: e.import_batch_id, href: `/portal/finances/ledger/expense/${e.id}`,
    })),
    ...inc.map((i): Line => ({
      key: `i${i.id}`, kind: "income", id: i.id, date: i.received_on, what: i.description || i.source_name || "Income", who: i.source_name,
      categoryId: i.category_id, categoryLabel: ctx.tree.label(i.category_id, true), fundId: i.fund_id, amount: Number(i.amount), status: null,
      receipt: null, batch: i.import_batch_id, href: `/portal/finances/ledger/income/${i.id}`,
    })),
    ...awards.filter((a) => a.cash && a.kind !== "in_kind").map((a): Line => {
      const cat = ctx.tree.byKey(streamFor[a.kind] ?? "in_grant");
      return {
        key: `a${a.item_id}`, kind: "award", id: a.item_id, date: a.received_on, what: a.title, who: a.funder, categoryId: cat?.id ?? null,
        categoryLabel: cat?.label ?? a.kind, fundId: a.fund_id, amount: Number(a.cash), status: a.received_on ? null : "promised",
        receipt: null, batch: null, href: `/portal/sponsors/items/${a.item_id}`, pledged: !a.received_on,
      };
    }),
  ];
  if (catIds) lines = lines.filter((l) => l.categoryId && catIds.includes(l.categoryId));
  if (sp.fund) lines = lines.filter((l) => (sp.fund === "general" ? !l.fundId : l.fundId === sp.fund));
  const q = (sp.q ?? "").trim().toLowerCase();
  if (q) lines = lines.filter((l) => `${l.what} ${l.who ?? ""} ${l.categoryLabel}`.toLowerCase().includes(q));
  lines.sort((a, b) => (b.date ?? "9999").localeCompare(a.date ?? "9999"));

  const counted = lines.filter((l) => !l.pledged && (l.status == null || l.status === "paid"));
  const totalIn = counted.filter((l) => l.amount > 0).reduce((s, l) => s + l.amount, 0);
  const totalOut = counted.filter((l) => l.amount < 0).reduce((s, l) => s - l.amount, 0);
  const uncatCount = lines.filter((l) => l.categoryId && uncatIds.includes(l.categoryId)).length;

  const outOpts = ctx.tree.options("out");
  const inOpts = ctx.tree.options("in", { manualOnly: true });
  const qs = (over: Partial<SP>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...over })) if (v) p.set(k, String(v));
    return `?${p.toString()}`;
  };
  const filterLabel = [
    sp.cat && ctx.tree.byId.has(sp.cat) ? ctx.tree.label(sp.cat, true) : null,
    sp.fund ? fundName(sp.fund === "general" ? null : sp.fund) + " fund" : null,
    sp.status ? EXPENSE_STATUS[sp.status]?.label : null,
    sp.uncat === "1" ? "Needs a category" : null,
  ].filter(Boolean);

  return (
    <main className="mx-auto max-w-[1300px] px-6 py-10">
      <PageHead eyebrowText="FIN · Ledger" title="Ledger"
        actions={
          <>
            <SeasonPicker seasons={seasons} value={season} allowAll />
            {canRecord && <Link href="/portal/finances/ledger/new?kind=expense" className={btnCta}>+ Expense</Link>}
            {canRecord && <Link href="/portal/finances/ledger/new?kind=income" className={btnGhost}>+ Income</Link>}
            {ctx.can("export") && <a href={`/portal/finances/export?season=${season}`} className={btnGhost}>Download CSV</a>}
          </>
        }>
        Every dollar in and out. Grant and sponsorship rows come from Grants &amp; Sponsors (edit them there); fees are on the Fees tab.
      </PageHead>
      <FinNav active="ledger" can={ctx.can} pending={pending} />

      <form className="mt-4 flex flex-wrap items-center gap-2" action="/portal/finances/ledger">
        <input type="hidden" name="season" value={season} />
        {sp.cat && <input type="hidden" name="cat" value={sp.cat} />}
        {sp.fund && <input type="hidden" name="fund" value={sp.fund} />}
        <input name="q" defaultValue={sp.q ?? ""} placeholder="Search description, vendor, category" className={`${inputBase} w-64`} aria-label="Search" />
        <select name="kind" defaultValue={kind} className={inputBase} aria-label="Type">
          <option value="all">Money in and out</option>
          <option value="expense">Expenses</option>
          <option value="income">Ledger income</option>
          <option value="award">Grants &amp; sponsorships</option>
        </select>
        <select name="status" defaultValue={sp.status ?? ""} className={inputBase} aria-label="Status">
          <option value="">Any status</option>
          {Object.entries(EXPENSE_STATUS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
        </select>
        <button className={btnSmall}>Filter</button>
        {uncatCount > 0 && sp.uncat !== "1" && <Link href={qs({ uncat: "1" })} className={`${btnSmall} !border-[#b45309] !text-[#b45309]`}>{uncatCount} need a category</Link>}
        {filterLabel.length > 0 && (
          <span className={`text-sm ${muted}`}>
            Showing {filterLabel.join(" · ")} · <Link className={linkCls} href={qs({ cat: undefined, fund: undefined, status: undefined, uncat: undefined })}>clear</Link>
          </span>
        )}
      </form>

      <div className="mt-3 flex flex-wrap gap-4 text-sm">
        <span>In <b className="font-mono tabular-nums">{money(totalIn)}</b></span>
        <span>Out <b className="font-mono tabular-nums">{money(totalOut)}</b></span>
        <span className={muted}>{lines.length} row{lines.length === 1 ? "" : "s"}{season !== "all" ? ` in ${seasonLabel(season)}` : ""}. Totals count paid and received only.</span>
      </div>

      {lines.length ? (
        <div className="portal-surface mt-3 overflow-x-auto rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)]">
          <table className="w-full min-w-[980px] text-sm">
            <thead>
              <tr className="border-b border-[color:var(--p-border-strong)] text-left font-mono text-[0.62rem] uppercase tracking-[0.1em] text-[color:var(--p-accent)]">
                <th className="px-3 py-2">Date</th><th className="px-3 py-2">What</th><th className="px-3 py-2">Category</th>
                <th className="px-3 py-2">Fund</th><th className="px-3 py-2 text-right">Amount</th><th className="px-3 py-2">Status</th><th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--p-border)]">
              {lines.map((l) => (
                <tr key={l.key} className={l.status === "void" || l.status === "declined" ? "opacity-50" : ""}>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{l.date ? shortDate(l.date, true) : <span className={faint}>not yet</span>}</td>
                  <td className="px-3 py-2">
                    <div className="font-semibold">{l.what}</div>
                    {l.who && l.who !== l.what && <div className={`text-xs ${muted}`}>{l.who}</div>}
                    {l.kind === "award" && <div className={`text-[0.65rem] uppercase tracking-[0.08em] ${faint}`}>from Grants &amp; Sponsors</div>}
                  </td>
                  <td className="px-3 py-2">
                    {canRecord && l.kind !== "award" && l.categoryId ? (
                      <CategorizeSelect kind={l.kind as "expense" | "income"} id={l.id} value={l.categoryId} options={l.kind === "expense" ? outOpts : inOpts} />
                    ) : (
                      <span className="text-xs">{l.categoryLabel}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs">{fundName(l.fundId)}</td>
                  <td className={`whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums ${l.amount > 0 ? "text-[#2f6b3a] [[data-portal-theme=dark]_&]:text-[#7fc48c]" : ""}`}>
                    {l.amount > 0 ? "+" : "−"}{money(Math.abs(l.amount))}
                  </td>
                  <td className="px-3 py-2">
                    {l.status === "promised" ? <span className={`text-xs ${muted}`}>Promised</span>
                      : l.status ? <StatusPill label={EXPENSE_STATUS[l.status]?.label ?? l.status} color={EXPENSE_STATUS[l.status]?.color ?? "#64748b"} /> : null}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    {l.receipt && <a href={l.receipt} target="_blank" rel="noreferrer" className={`${linkCls} mr-3 text-xs`}>Receipt</a>}
                    {l.href && <Link href={l.href} className={btnSmall}>{l.kind === "award" ? "Open" : canRecord ? "Edit" : "View"}</Link>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="mt-4"><Empty>Nothing matches. {canRecord ? <>Add an entry, or <Link className={linkCls} href="/portal/finances/import">import a spreadsheet or bank statement</Link>.</> : null}</Empty></div>
      )}

      {canRecord && (batches.data ?? []).length > 0 && (
        <p className={`mt-4 text-xs ${muted}`}>
          Recent imports are listed on the <Link className={linkCls} href="/portal/finances/import">Import</Link> page, where you can undo one.
        </p>
      )}
    </main>
  );
}
