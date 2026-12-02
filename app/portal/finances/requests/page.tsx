import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { loadAccounts, peopleNames, pendingRequests, requireFin, signReceipts } from "@/lib/finance-server";
import { EXPENSE_STATUS, money, shortDate, todayCT, type ExpenseRow } from "@/lib/finance";
import ActionForm from "@/app/portal/sponsors/_components/ActionForm";
import { markPaid, submitRequest } from "../actions";
import { EntryForm } from "../_components/client";
import { formOptions } from "../_components/options";
import Decide from "./Decide";
import { Empty, FinNav, PageHead, StatusPill, faint, inputBase, linkCls, muted, panel, sectionTitle } from "../_components/ui";

export const metadata: Metadata = { title: "Requests · Finances" };

export default async function Requests() {
  const ctx = await requireFin("/portal/finances/requests", ["submit_expense", "approve", "record"]);
  const sb = await createClient();
  const [o, pending, accounts, { data: mineData }, { data: queueData }, { data: toPayData }] = await Promise.all([
    formOptions(ctx, sb),
    pendingRequests(ctx),
    ctx.can("record") ? loadAccounts(sb) : Promise.resolve([]),
    sb.from("fin_expenses").select("*").eq("requested_by", ctx.me.id).order("created_at", { ascending: false }).limit(50),
    ctx.can("approve") || ctx.can("record") ? sb.from("fin_expenses").select("*").eq("status", "requested").order("created_at") : Promise.resolve({ data: [] }),
    ctx.can("record") ? sb.from("fin_expenses").select("*").eq("status", "approved").order("approved_at") : Promise.resolve({ data: [] }),
  ]);
  const mine = (mineData ?? []) as ExpenseRow[];
  const queue = (queueData ?? []) as ExpenseRow[];
  const toPay = (toPayData ?? []) as ExpenseRow[];
  const all = [...mine, ...queue, ...toPay];
  const [names, receipts] = await Promise.all([
    peopleNames(sb, all.flatMap((e) => [e.requested_by, e.reimburse_to, e.approved_by])),
    signReceipts(sb, all.map((e) => e.receipt_path)),
  ]);
  const today = todayCT();
  const Row = ({ e, children }: { e: ExpenseRow; children?: React.ReactNode }) => (
    <li className={`${panel} grid gap-2`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-semibold">{e.description}{e.vendor ? <span className={`font-normal ${muted}`}> · {e.vendor}</span> : null}</span>
        <span className="font-mono tabular-nums">{money(Number(e.amount))}</span>
      </div>
      <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-xs ${muted}`}>
        <StatusPill label={EXPENSE_STATUS[e.status]?.label ?? e.status} color={EXPENSE_STATUS[e.status]?.color ?? "#64748b"} />
        <span>{shortDate(e.spent_on, true)}</span>
        <span>{ctx.tree.label(e.category_id, true)}</span>
        {e.requested_by && <span>from {names[e.requested_by] ?? "a member"}</span>}
        {e.paid_by === "person" && e.reimburse_to && <span>pay back {names[e.reimburse_to] ?? "a member"}</span>}
        {e.paid_by === "team" && <span>team to buy</span>}
        {e.receipt_path && receipts[e.receipt_path] ? <a className={linkCls} href={receipts[e.receipt_path]} target="_blank" rel="noreferrer">Receipt</a> : <span className={faint}>no receipt</span>}
        <Link className={linkCls} href={`/portal/finances/ledger/expense/${e.id}`}>Details</Link>
      </div>
      {e.notes && <p className="text-sm">{e.notes}</p>}
      {e.decision_note && <p className={`text-sm ${muted}`}>Approver: {e.decision_note}</p>}
      {children}
    </li>
  );

  return (
    <main className="mx-auto max-w-[1000px] px-6 py-10">
      <PageHead eyebrowText="FIN · Requests" title="Expense requests">
        Ask before you buy, or ask to be paid back. A Lead or the treasurer approves it, then the treasurer pays it.
      </PageHead>
      <FinNav active="requests" can={ctx.can} pending={pending} />

      {(ctx.can("approve") || ctx.can("record")) && (
        <section className="mt-6">
          <h2 className={sectionTitle}>Waiting for approval</h2>
          {queue.length ? (
            <ul className="mt-3 grid gap-3">
              {queue.map((e) => (
                <Row key={e.id} e={e}>{ctx.can("approve") || ctx.can("record") ? <Decide id={e.id} own={e.requested_by === ctx.me.id && !ctx.can("record")} /> : null}</Row>
              ))}
            </ul>
          ) : <div className="mt-3"><Empty>Nothing waiting.</Empty></div>}
        </section>
      )}

      {ctx.can("record") && (
        <section className="mt-8">
          <h2 className={sectionTitle}>Approved, to pay</h2>
          {toPay.length ? (
            <ul className="mt-3 grid gap-3">
              {toPay.map((e) => (
                <Row key={e.id} e={e}>
                  <ActionForm action={markPaid.bind(null, e.id)} submitLabel={e.paid_by === "person" ? "Mark paid back" : "Mark paid"} className="flex flex-wrap items-center gap-2">
                    <input type="date" name="paid_on" defaultValue={today} className={inputBase} aria-label="Paid on" />
                    {accounts.length > 0 && (
                      <select name="account_id" className={inputBase} aria-label="From account">
                        {accounts.filter((a) => !a.archived_at).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                      </select>
                    )}
                  </ActionForm>
                </Row>
              ))}
            </ul>
          ) : <div className="mt-3"><Empty>Nothing approved and unpaid.</Empty></div>}
        </section>
      )}

      {(ctx.can("submit_expense") || ctx.can("record")) && (
        <section className={`${panel} mt-8`}>
          <h2 className={sectionTitle}>New request</h2>
          <p className={`text-sm ${muted}`}>Add a photo or PDF of the receipt if you have one.</p>
          <div className="mt-3">
            <EntryForm kind="expense" request action={submitRequest} categories={o.out} funds={[]} accounts={[]}
              done="/portal/finances/requests" submitLabel="Send for approval" />
          </div>
        </section>
      )}

      {mine.length > 0 && (
        <section className="mt-8">
          <h2 className={sectionTitle}>Your requests</h2>
          <ul className="mt-3 grid gap-3">{mine.map((e) => <Row key={e.id} e={e} />)}</ul>
        </section>
      )}
    </main>
  );
}
