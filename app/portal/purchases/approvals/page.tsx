import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { canApproveAny, fundOptions, loadLines, loadRequests, peopleNames, requirePur, waitingCounts } from "@/lib/purchases-server";
import { isLate, money, ref, shortDate, todayCT, workOrder } from "@/lib/purchases";
import { redirect } from "next/navigation";
import { DecidePanel } from "../_components/client";
import { Empty, Flag, PageHead, PriorityChip, PurNav, StatusChip, faint, linkCls, muted, panel, sectionTitle } from "../_components/ui";

export const metadata: Metadata = { title: "Approvals · Purchases" };

export default async function Approvals() {
  const ctx = await requirePur("/portal/purchases/approvals");
  if (!canApproveAny(ctx)) redirect("/portal/purchases");
  const sb = await createClient();
  const [{ data: ids }, waiting, pendingAll, { data: budgets }, { data: fundsLeft }] = await Promise.all([
    sb.rpc("pur_my_approvals"),
    waitingCounts(),
    loadRequests(sb, ctx.me, { status: ["submitted"] }),
    sb.rpc("pur_budget_table", { p_season: ctx.currentSeason }),
    sb.rpc("pur_fund_table"),
  ]);
  const mineIds = ((ids ?? []) as unknown[]).map((x) => (typeof x === "string" ? x : (x as { pur_my_approvals: string }).pur_my_approvals));
  const mine = (await loadRequests(sb, ctx.me, { ids: mineIds, status: undefined })).sort(workOrder);
  const others = pendingAll.filter((r) => !mineIds.includes(r.id)).sort(workOrder);
  const [names, lines, { data: approvals }] = await Promise.all([
    peopleNames(sb, [...mine, ...others].map((r) => r.requested_by)),
    loadLines(sb, mine.map((r) => r.id)),
    sb.from("pur_approvals").select("request_id, approver_id, decision, superseded").in("request_id", [...mine, ...others].map((r) => r.id).concat("00000000-0000-0000-0000-000000000000")).eq("decision", "approve").eq("superseded", false),
  ]);
  const approverNames = await peopleNames(sb, (approvals ?? []).map((a) => a.approver_id as string));
  const vendorName = new Map(ctx.vendors.map((v) => [v.id, v.name]));
  const fundName = new Map(ctx.funds.map((f) => [f.id, f.name]));
  const budgetBy = new Map(((budgets ?? []) as { category_id: string; budget: number; used: number }[]).map((b) => [b.category_id, b]));
  const fundBy = new Map(((fundsLeft ?? []) as { fund_id: string; used: number; size: number | null }[]).map((f) => [f.fund_id, f]));
  const today = todayCT();
  const budgetFor = (catId: string | null) => {
    if (!catId) return null;
    for (const c of ctx.tree.path(catId).reverse()) { const b = budgetBy.get(c.id); if (b) return { ...b, label: c.label }; }
    return null;
  };
  const cats = ctx.tree.options("out");
  const funds = fundOptions(ctx);

  return (
    <main className="mx-auto max-w-[1600px] px-6 py-10">
      <PageHead eyebrowText="BUY · Approvals" title="Approvals">
        Up to {money(ctx.settings.small_max)} takes one approver. Over that it takes someone who can approve large purchases, and over {money(ctx.settings.large_over)} it takes two, one of them with Finance sign-off.
      </PageHead>
      <PurNav active="approvals" can={ctx.can} waiting={waiting} />

      <section className="mt-6">
        <h2 className={sectionTitle}>Waiting on you <span className={faint}>{mine.length}</span></h2>
        {mine.length ? (
          <ul className="mt-3 grid gap-4">
            {mine.map((r) => {
              const b = budgetFor(r.category_id);
              const f = r.fund_id ? fundBy.get(r.fund_id) : null;
              const ls = lines.filter((l) => l.request_id === r.id);
              const prior = (approvals ?? []).filter((a) => a.request_id === r.id);
              const amount = r.edited_from != null ? r.est_total : Number(r.actual_total ?? r.est_total);
              const mode = r.status === "submitted" ? "approve" : r.overrun_pending ? "overrun" : "review";
              return (
                <li key={r.id} className={panel}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span>
                      <span className={`font-mono text-xs ${faint}`}>{ref(r.num)}</span>{" "}
                      <Link href={`/portal/purchases/${r.id}`} className={`font-semibold ${linkCls}`}>{r.title}</Link>{" "}
                      <PriorityChip p={r.priority} />
                    </span>
                    <span className="font-mono text-lg font-bold tabular-nums">{money(amount)}</span>
                  </div>
                  <div className={`mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm ${muted}`}>
                    <StatusChip r={r} />
                    <span>{names[r.requested_by ?? ""] ?? "Someone"}</span>
                    {r.vendor_id && <span>{vendorName.get(r.vendor_id)}</span>}
                    <span>{ctx.tree.label(r.category_id, true)}</span>
                    {r.needed_by && <span className={isLate(r, today) ? "font-semibold text-[color:var(--p-error-text)]" : ""}>needed {shortDate(r.needed_by)}</span>}
                    {r.pays === "person" && <Flag tone="info">{r.gift ? "Gift to the team" : "Out of pocket"}</Flag>}
                    {r.fund_id && <Flag tone="info">{fundName.get(r.fund_id)}</Flag>}
                    {prior.length > 0 && <span>Already approved by {prior.map((a) => approverNames[a.approver_id as string]).join(", ")}</span>}
                  </div>
                  {r.edited_from != null && <p className="mt-2 text-sm">It was edited after it was bought: the total went from {money(r.edited_from)} to {money(r.est_total)}.</p>}
                  {r.reason && <p className="mt-2 text-sm">{r.reason}</p>}
                  {ls.length > 0 && (
                    <p className={`mt-1 text-xs ${faint}`}>{ls.slice(0, 6).map((l) => `${l.qty} × ${l.name}`).join(" · ")}{ls.length > 6 ? ` · +${ls.length - 6} more` : ""}</p>
                  )}
                  <p className="mt-2 text-xs">
                    {r.gift ? <span className={faint}>A gift: no team money or budget is used.</span> : b ? <>Budget {b.label}: {money(Math.max(0, Number(b.budget) - Number(b.used)))} left of {money(Number(b.budget))}
                      {Number(b.used) + (r.status === "submitted" ? amount : 0) > Number(b.budget) && <> <Flag tone="bad">Goes over</Flag></>}</> : <span className={faint}>No budget line for this category.</span>}
                    {f && <> · Fund: {f.size != null ? `${money(Math.max(0, Number(f.size) - Number(f.used)))} left` : `${money(Number(f.used))} spent so far`}</>}
                  </p>
                  <div className="mt-3">
                    <DecidePanel id={r.id} mode={mode} categories={cats} funds={funds} categoryId={r.category_id} fundId={r.fund_id} />
                  </div>
                </li>
              );
            })}
          </ul>
        ) : <div className="mt-3"><Empty>Nothing waiting on you.</Empty></div>}
      </section>

      {others.length > 0 && (
        <section className="mt-10">
          <h2 className={sectionTitle}>Waiting on someone else</h2>
          <p className={`mt-1 text-sm ${muted}`}>Your own requests, ones you&apos;ve already approved, and ones that need a different approver.</p>
          <ul className="mt-3 grid gap-2 text-sm">
            {others.map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline gap-x-3">
                <span className={`font-mono text-xs ${faint}`}>{ref(r.num)}</span>
                <Link href={`/portal/purchases/${r.id}`} className={linkCls}>{r.title}</Link>
                <span className="font-mono tabular-nums">{money(r.est_total)}</span>
                <span className={muted}>{names[r.requested_by ?? ""]}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
