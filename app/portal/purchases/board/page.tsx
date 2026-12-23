import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { loadRequests, peopleNames, requirePur, waitingCounts } from "@/lib/purchases-server";
import { COLUMNS, columnOf, money, seasonLabel, todayCT, workOrder, type ColumnKey, type PurRequest } from "@/lib/purchases";
import { prevSeason } from "@/lib/funding";
import { PageHead, PurNav, RequestCard, faint, muted } from "../_components/ui";

export const metadata: Metadata = { title: "Board · Purchases" };

const SHOWN: ColumnKey[] = ["draft", "submitted", "to_order", "owed", "gift_check", "ordered", "received", "reimbursed", "gifted"];

export default async function Board({ searchParams }: { searchParams: Promise<{ season?: string; drafts?: string }> }) {
  const ctx = await requirePur("/portal/purchases/board", "view_all");
  const sp = await searchParams;
  const season = sp.season && /^\d{4}-\d{2}$/.test(sp.season) ? sp.season : ctx.currentSeason;
  const sb = await createClient();
  const [rows, waiting] = await Promise.all([
    loadRequests(sb, ctx.me, { season, status: ["draft", "submitted", "approved", "ordered", "received", "reimbursed", "gifted"] }),
    waitingCounts(),
  ]);
  // Other people's drafts stay private to them; show only mine.
  const visible = rows.filter((r) => r.status !== "draft" || r.requested_by === ctx.me.id);
  const names = await peopleNames(sb, visible.map((r) => r.requested_by));
  const vendorName = new Map(ctx.vendors.map((v) => [v.id, v.name]));
  const fundName = new Map(ctx.funds.map((f) => [f.id, f.name]));
  const today = todayCT();
  const by = new Map<ColumnKey, PurRequest[]>();
  for (const r of visible) by.set(columnOf(r), [...(by.get(columnOf(r)) ?? []), r]);
  const seasons = [ctx.currentSeason, prevSeason(ctx.currentSeason), prevSeason(prevSeason(ctx.currentSeason))];

  return (
    <main className="mx-auto max-w-[1600px] px-6 py-10">
      <PageHead eyebrowText="BUY · Board" title="Board">Every purchase this season by where it is. Open one to act on it.</PageHead>
      <PurNav active="board" can={ctx.can} waiting={waiting} />
      <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
        <span className={muted}>Season:</span>
        {seasons.map((s) => (
          <Link key={s} href={`?season=${s}`} aria-current={s === season ? "page" : undefined}
            className={`rounded px-2 py-0.5 ${s === season ? "bg-[color:var(--p-hint-bg)] font-semibold text-[color:var(--p-accent)]" : muted}`}>{seasonLabel(s)}</Link>
        ))}
      </div>
      <div className="mt-4 flex gap-3 overflow-x-auto pb-4">
        {COLUMNS.filter((c) => SHOWN.includes(c.key)).map((c) => {
          const list = (by.get(c.key) ?? []).sort(workOrder);
          const closed = c.key === "received" || c.key === "reimbursed" || c.key === "gifted";
          const shown = closed ? list.slice(0, 15) : list;
          const sum = list.reduce((s, r) => s + Number(r.actual_total ?? r.approved_total ?? r.est_total), 0);
          return (
            <section key={c.key} className="w-[272px] shrink-0">
              <header className="mb-2 flex items-baseline justify-between gap-2 border-b-2 pb-1" style={{ borderColor: c.color }}>
                <h2 className="font-mono text-xs font-bold uppercase tracking-[0.1em] text-[color:var(--p-text)]">{c.label} <span className={faint}>{list.length}</span></h2>
                <span className={`font-mono text-xs tabular-nums ${muted}`}>{money(sum)}</span>
              </header>
              <div className="grid gap-2">
                {shown.map((r) => (
                  <RequestCard key={r.id} r={r} today={today} vendor={r.vendor_id ? vendorName.get(r.vendor_id) : undefined}
                    who={names[r.requested_by ?? ""]} fund={r.fund_id ? fundName.get(r.fund_id) : null} />
                ))}
                {!list.length && <p className={`text-xs ${faint}`}>Nothing here.</p>}
                {closed && list.length > shown.length && <Link href={`/portal/purchases/table?season=${season}&status=${c.key}`} className={`text-xs ${muted} underline`}>All {list.length} in the table →</Link>}
              </div>
            </section>
          );
        })}
      </div>
    </main>
  );
}
