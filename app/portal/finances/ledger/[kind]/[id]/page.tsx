import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { peopleNames, requireFin, signReceipts } from "@/lib/finance-server";
import { EXPENSE_STATUS, money, seasonLabel, shortDate, type ExpenseRow, type IncomeRow } from "@/lib/finance";
import { saveExpense, saveIncome } from "../../../actions";
import { DeleteEntry, EntryForm, ReceiptBox } from "../../../_components/client";
import { formOptions } from "../../../_components/options";
import { PageHead, StatusPill, linkCls, muted, panel, sectionTitle } from "../../../_components/ui";

export const metadata: Metadata = { title: "Entry · Finances" };

export default async function EditEntry({ params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params;
  if ((kind !== "expense" && kind !== "income") || !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await requireFin(`/portal/finances/ledger/${kind}/${id}`);
  const sb = await createClient();
  const { data } = await sb.from(kind === "income" ? "fin_income" : "fin_expenses").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const canEdit = ctx.can("record");
  const o = await formOptions(ctx, sb, { members: kind === "expense" && canEdit });
  const { data: log } = ctx.can("view_detail")
    ? await sb.from("fin_activity").select("at, actor_id, action, detail").eq("row_id", id).order("at", { ascending: false }).limit(30)
    : { data: [] };
  const names = await peopleNames(sb, [...(log ?? []).map((l) => l.actor_id as string), (data as ExpenseRow).requested_by, (data as ExpenseRow).approved_by, (data as ExpenseRow).reimburse_to]);

  if (kind === "income") {
    const r = data as IncomeRow;
    return (
      <main className="mx-auto max-w-[900px] px-6 py-10">
        <Link href={`/portal/finances/ledger?season=${r.season}`} className={`${linkCls} text-sm`}>← Ledger</Link>
        <PageHead eyebrowText={`FIN · ${seasonLabel(r.season)}`} title={`${money(Number(r.amount))} in`}
          actions={canEdit ? <DeleteEntry kind="income" id={id} after="/portal/finances/ledger" /> : null}>
          {r.source_name ?? r.description ?? ""} · {shortDate(r.received_on, true)} · {ctx.tree.label(r.category_id, true)}
        </PageHead>
        {canEdit && (
          <div className={`${panel} mt-6`}>
            <EntryForm kind="income" action={saveIncome.bind(null, id)} values={{ ...r, id, amount: String(r.amount) } as unknown as Record<string, string>}
              categories={o.inc} funds={o.funds} accounts={o.accounts} done={`/portal/finances/ledger?season=${r.season}`} />
          </div>
        )}
        <History log={log ?? []} names={names} />
      </main>
    );
  }

  const e = data as ExpenseRow & { purchase_id?: string | null };
  // Rows written by the Purchases app are changed there, so edits here don't get overwritten.
  const fromPurchase = e.purchase_id
    ? ((await sb.from("pur_requests").select("id, num").eq("id", e.purchase_id).maybeSingle()).data as { id: string; num: number } | null)
    : null;
  const receipt = (await signReceipts(sb, [e.receipt_path]))[e.receipt_path ?? ""] ?? null;
  const st = EXPENSE_STATUS[e.status];
  return (
    <main className="mx-auto max-w-[900px] px-6 py-10">
      <Link href={`/portal/finances/ledger?season=${e.season}`} className={`${linkCls} text-sm`}>← Ledger</Link>
      <PageHead eyebrowText={`FIN · ${seasonLabel(e.season)}`} title={`${money(Number(e.amount))} · ${e.description}`}
        actions={canEdit && !e.purchase_id ? <DeleteEntry kind="expense" id={id} after="/portal/finances/ledger" /> : null}>
        <span className="inline-flex flex-wrap items-center gap-3">
          <StatusPill label={st?.label ?? e.status} color={st?.color ?? "#64748b"} />
          <span>{shortDate(e.spent_on, true)} · {ctx.tree.label(e.category_id, true)}</span>
          {e.requested_by && <span>Asked for by {names[e.requested_by] ?? "a member"}</span>}
          {e.approved_by && <span>{e.status === "declined" ? "Declined" : "Approved"} by {names[e.approved_by] ?? "a member"}</span>}
        </span>
      </PageHead>
      {e.decision_note && <p className={`mt-3 text-sm ${muted}`}>Note from the approver: {e.decision_note}</p>}
      {e.purchase_id && (
        <p className={`${panel} mt-4 text-sm`}>
          This expense is managed by the Purchases app{fromPurchase ? <> (<Link href={`/portal/purchases/${fromPurchase.id}`} className={linkCls}>P-{String(fromPurchase.num).padStart(4, "0")}</Link>)</> : null}.
          Its amount, date and status follow the purchase, so change them there.
        </p>
      )}
      <section className={`${panel} mt-6`}>
        <h2 className={sectionTitle}>Receipt</h2>
        <div className="mt-2"><ReceiptBox expenseId={id} url={receipt} canEdit={!e.purchase_id && (canEdit || (e.requested_by === ctx.me.id && e.status === "requested"))} />
          {e.purchase_id && <p className={`mt-1 text-xs ${muted}`}>Receipts for purchases live on the purchase page.</p>}</div>
      </section>
      {canEdit && !e.purchase_id && (
        <div className={`${panel} mt-6`}>
          <EntryForm kind="expense" action={saveExpense.bind(null, id)}
            values={{ ...e, id, amount: String(e.amount) } as unknown as Record<string, string>}
            categories={o.out} funds={o.funds} accounts={o.accounts} members={o.members} done={`/portal/finances/ledger?season=${e.season}`} />
        </div>
      )}
      <History log={log ?? []} names={names} />
    </main>
  );
}

function History({ log, names }: { log: { at: string; actor_id: string | null; action: string; detail: Record<string, unknown> | null }[]; names: Record<string, string> }) {
  if (!log.length) return null;
  return (
    <section className="mt-8">
      <h2 className={sectionTitle}>History</h2>
      <ul className={`mt-2 space-y-1 text-sm ${muted}`}>
        {log.map((l, i) => (
          <li key={i}>
            {new Date(l.at).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" })}
            {" · "}{l.actor_id ? names[l.actor_id] ?? "A member" : "System"} {l.action === "insert" ? "added it" : l.action === "delete" ? "deleted it" : `changed ${Object.keys(l.detail ?? {}).filter((k) => k !== "season").join(", ") || "it"}`}
          </li>
        ))}
      </ul>
    </section>
  );
}
