import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { activeMembers, loadOrders, loadRequests, peopleNames, requirePur, waitingCounts } from "@/lib/purchases-server";
import { COLUMNS, columnOf, isLate, money, ref, seasonLabel, shortDate, todayCT } from "@/lib/purchases";
import { prevSeason } from "@/lib/funding";
import { indentLabel } from "@/lib/finance";
import { toFilter, type TableParams } from "./filters";
import { Empty, PageHead, PriorityChip, PurNav, StatusChip, btnCta, btnGhost, faint, inputBase, linkCls, muted } from "../_components/ui";

export const metadata: Metadata = { title: "Table · Purchases" };

export default async function Table({ searchParams }: { searchParams: Promise<TableParams> }) {
  const ctx = await requirePur("/portal/purchases/table", "view_all");
  const sp = await searchParams;
  const { filter, season, col } = toFilter(ctx, sp);
  const sb = await createClient();
  const [rowsAll, waiting, members] = await Promise.all([loadRequests(sb, ctx.me, filter), waitingCounts(), activeMembers(sb)]);
  const rows = rowsAll.filter((r) => (col === "to_order" || col === "owed" || col === "gift_check" ? columnOf(r) === col : true));
  const [names, orders] = await Promise.all([peopleNames(sb, rows.map((r) => r.requested_by)), loadOrders(sb, rows.map((r) => r.order_id))]);
  const vendorName = new Map(ctx.vendors.map((v) => [v.id, v.name]));
  const fundName = new Map(ctx.funds.map((f) => [f.id, f.name]));
  const methodName = new Map(ctx.methods.map((m) => [m.id, m.name]));
  const today = todayCT();
  const total = rows.reduce((s, r) => s + Number(r.actual_total ?? r.approved_total ?? r.est_total), 0);
  const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]).toString();
  const seasons = [ctx.currentSeason, prevSeason(ctx.currentSeason), prevSeason(prevSeason(ctx.currentSeason)), prevSeason(prevSeason(prevSeason(ctx.currentSeason)))];
  const sel = `${inputBase} py-1 text-xs`;

  return (
    <main className="mx-auto max-w-[1600px] px-6 py-10">
      <PageHead eyebrowText="BUY · Table" title="All purchases"
        actions={ctx.can("export") ? <a href={`/portal/purchases/export${qs ? `?${qs}` : ""}`} className={btnGhost}>Download CSV</a> : undefined}>
        Filter by season, status, category, fund and more. Totals use the actual cost when known.
      </PageHead>
      <PurNav active="table" can={ctx.can} waiting={waiting} />

      <form className="mt-4 flex flex-wrap items-end gap-2" method="get">
        <input type="search" name="q" defaultValue={sp.q ?? ""} maxLength={200} placeholder="Search items, vendors, receipts" className={`${inputBase} w-60 py-1 text-xs`} aria-label="Search purchases and receipts" />
        <select name="season" defaultValue={season} className={sel} aria-label="Season">
          {seasons.map((s) => <option key={s} value={s}>{seasonLabel(s)}</option>)}
          <option value="all">All seasons</option>
        </select>
        <select name="status" defaultValue={col ?? ""} className={sel} aria-label="Status">
          <option value="">Any status</option>
          <option value="open">Still open</option>
          {COLUMNS.filter((c) => c.key !== "draft").map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
        <select name="category" defaultValue={sp.category ?? ""} className={sel} aria-label="Category">
          <option value="">Any category</option>
          {ctx.tree.options("out").map((o) => <option key={o.id} value={o.id}>{indentLabel(o)}</option>)}
        </select>
        <select name="fund" defaultValue={sp.fund ?? ""} className={sel} aria-label="Fund">
          <option value="">Any fund</option>
          <option value="general">General (unrestricted)</option>
          {ctx.funds.filter((f) => f.restricted).map((f) => <option key={f.id} value={f.id}>{f.name} ({seasonLabel(f.season)})</option>)}
        </select>
        <select name="vendor" defaultValue={sp.vendor ?? ""} className={sel} aria-label="Vendor">
          <option value="">Any vendor</option>
          {ctx.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
        <select name="who" defaultValue={sp.who ?? ""} className={sel} aria-label="Requested by">
          <option value="">Anyone</option>
          {members.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
        <select name="subteam" defaultValue={sp.subteam ?? ""} className={sel} aria-label="Sub-team">
          <option value="">Any sub-team</option>
          {ctx.settings.subteams.map((s) => <option key={s}>{s}</option>)}
        </select>
        <select name="method" defaultValue={sp.method ?? ""} className={sel} aria-label="Paid with">
          <option value="">Any payment</option>
          {ctx.methods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <button type="submit" className={btnCta}>Filter</button>
        {qs && <Link href="/portal/purchases/table" className={`text-sm ${muted} underline`}>Clear</Link>}
      </form>

      <p className={`mt-3 text-sm ${muted}`}>{rows.length} purchases · {money(total)}</p>
      {rows.length ? (
        <div className="portal-surface mt-2 overflow-x-auto rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)]">
          <table className="w-full min-w-[1100px] text-sm">
            <thead>
              <tr className="border-b border-[color:var(--p-border-strong)] text-left font-mono text-[0.62rem] uppercase tracking-[0.1em] text-[color:var(--p-accent)]">
                <th className="px-3 py-2">#</th><th className="px-3 py-2">Purchase</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Vendor</th>
                <th className="px-3 py-2">Category</th><th className="px-3 py-2">Fund</th><th className="px-3 py-2">By</th><th className="px-3 py-2">Needed</th>
                <th className="px-3 py-2">Paid with</th><th className="px-3 py-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const o = r.order_id ? orders.get(r.order_id) : null;
                return (
                  <tr key={r.id} className="border-b border-[color:var(--p-border)] align-top">
                    <td className={`px-3 py-2 font-mono text-xs ${faint}`}>{ref(r.num)}</td>
                    <td className="px-3 py-2"><Link href={`/portal/purchases/${r.id}`} className={linkCls}>{r.title}</Link> <PriorityChip p={r.priority} /></td>
                    <td className="px-3 py-2"><StatusChip r={r} /></td>
                    <td className="px-3 py-2">{r.vendor_id ? vendorName.get(r.vendor_id) : "—"}</td>
                    <td className="px-3 py-2">{ctx.tree.label(r.category_id)}</td>
                    <td className="px-3 py-2">{r.fund_id ? fundName.get(r.fund_id) : <span className={faint}>General</span>}</td>
                    <td className="px-3 py-2">{names[r.requested_by ?? ""] ?? "—"}{r.subteam ? <span className={`block text-xs ${faint}`}>{r.subteam}</span> : null}</td>
                    <td className={`px-3 py-2 text-xs ${isLate(r, today) ? "font-semibold text-[color:var(--p-error-text)]" : ""}`}>{r.needed_by ? shortDate(r.needed_by) : "—"}</td>
                    <td className="px-3 py-2 text-xs">{r.gift ? "Gift" : r.pays === "person" ? "Out of pocket" : o?.method_id ? methodName.get(o.method_id) : columnOf(r) === "to_order" ? <span className={faint}>not ordered</span> : "—"}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{money(r.actual_total ?? r.approved_total ?? r.est_total)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <div className="mt-3"><Empty>No purchases match.</Empty></div>}
    </main>
  );
}
