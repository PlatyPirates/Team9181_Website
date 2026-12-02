import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { loadAccounts, loadCharges, peopleNames, requireFin } from "@/lib/finance-server";
import { APPLIES_TO, PAY_METHODS, money, seasonLabel, shortDate, todayCT } from "@/lib/finance";
import ActionForm from "@/app/portal/sponsors/_components/ActionForm";
import { billStudents, recordPayment, removeCharge, setWaiver, updateSchedule, voidPayment } from "../../actions";
import { ActButton } from "../../_components/client";
import { Empty, Field, PageHead, Tile, faint, inputBase, inputCls, linkCls, muted, panel, sectionTitle } from "../../_components/ui";

export const metadata: Metadata = { title: "Fee · Finances" };

export default async function FeePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await requireFin(`/portal/finances/fees/${id}`, ["view_fees", "manage_fees"]);
  const sb = await createClient();
  const { data: s } = await sb.from("fin_fee_schedules").select("*").eq("id", id).maybeSingle();
  if (!s) notFound();
  const manage = ctx.can("manage_fees");
  const [charges, { data: students }, accounts, { data: pays }, { data: notes }] = await Promise.all([
    loadCharges(sb, { scheduleId: id }),
    sb.from("profiles").select("id, full_name, username, grad_year").eq("role", "student").eq("status", "active").order("full_name"),
    manage ? loadAccounts(sb) : Promise.resolve([]),
    sb.from("fin_fee_payments").select("id, charge_id, amount, paid_on, method, reference, voided_at, recorded_by").order("paid_on", { ascending: false }),
    manage ? sb.from("fin_fee_waiver_notes").select("charge_id, reason") : Promise.resolve({ data: [] }),
  ]);
  const chargeIds = new Set(charges.map((c) => c.id));
  const payments = (pays ?? []).filter((p) => chargeIds.has(p.charge_id as string));
  const noteBy = new Map((notes ?? []).map((n) => [n.charge_id as string, n.reason as string | null]));
  const names = await peopleNames(sb, payments.map((p) => p.recorded_by as string));
  const billed = new Set(charges.map((c) => c.studentId));
  const unbilled = (students ?? []).filter((p) => !billed.has(p.id as string));
  const due = charges.reduce((a, c) => a + c.amountDue - c.waived, 0);
  const paid = charges.reduce((a, c) => a + c.paid, 0);
  const today = todayCT();

  return (
    <main className="mx-auto max-w-[1100px] px-6 py-10">
      <Link href={`/portal/finances/fees?season=${s.season}`} className={`${linkCls} text-sm`}>← Fees</Link>
      <PageHead eyebrowText={`FIN · ${seasonLabel(s.season as string)}`} title={s.name as string}>
        {money(Number(s.amount))} per student · {APPLIES_TO.find((a) => a.key === s.applies_to)?.label}
        {s.due_on ? ` · due ${shortDate(s.due_on as string, true)}` : ""}{s.notes ? ` · ${s.notes}` : ""}
      </PageHead>

      <section className="mt-6 grid gap-3 sm:grid-cols-4">
        <Tile label="Billed" value={charges.length} sub={`${money(due)} after waivers`} />
        <Tile label="Collected" value={money(paid)} sub={due ? `${Math.round((paid / due) * 100)}%` : undefined} />
        <Tile label="Still owed" value={money(Math.max(due - paid, 0))} sub={`${charges.filter((c) => c.owed > 0).length} students`} tone={s.due_on && (s.due_on as string) < today && due > paid ? "bad" : undefined} />
        <Tile label="Waived" value={money(charges.reduce((a, c) => a + c.waived, 0))} sub={`${charges.filter((c) => c.waived > 0).length} students`} />
      </section>

      <section className="mt-8">
        <h2 className={sectionTitle}>Students</h2>
        {charges.length ? (
          <div className="portal-surface mt-3 overflow-x-auto rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)]">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b border-[color:var(--p-border-strong)] text-left font-mono text-[0.62rem] uppercase tracking-[0.1em] text-[color:var(--p-accent)]">
                  <th className="px-3 py-2">Student</th><th className="px-3 py-2 text-right">Fee</th><th className="px-3 py-2 text-right">Waived</th>
                  <th className="px-3 py-2 text-right">Paid</th><th className="px-3 py-2 text-right">Owed</th>{manage && <th className="px-3 py-2" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-[color:var(--p-border)]">
                {charges.map((c) => (
                  <tr key={c.id} className="align-top">
                    <td className="px-3 py-2 font-semibold">{c.studentName}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{money(c.amountDue)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{c.waived ? money(c.waived) : ""}{manage && noteBy.get(c.id) && <span className={`block text-[0.65rem] ${faint}`}>{noteBy.get(c.id)}</span>}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{money(c.paid)}</td>
                    <td className={`px-3 py-2 text-right font-mono tabular-nums ${c.owed ? "font-bold" : muted}`}>{c.owed ? money(c.owed) : "Paid"}</td>
                    {manage && (
                      <td className="px-3 py-2">
                        <details>
                          <summary className="cursor-pointer text-xs text-[color:var(--p-accent)]">Payment, waiver…</summary>
                          <div className="mt-2 grid gap-3 sm:min-w-[420px]">
                            <ActionForm action={recordPayment.bind(null, c.id)} submitLabel="Record payment" resetOnSave className="grid grid-cols-2 gap-2">
                              <input name="amount" required inputMode="decimal" defaultValue={c.owed || ""} placeholder="Amount" className={inputBase} aria-label="Amount" />
                              <input type="date" name="paid_on" defaultValue={today} className={inputBase} aria-label="Paid on" />
                              <select name="method" className={inputBase} aria-label="Method">{PAY_METHODS.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</select>
                              <input name="reference" placeholder="Check # or note" className={inputBase} aria-label="Reference" />
                              {accounts.length > 0 && (
                                <select name="account_id" className={`${inputBase} col-span-2`} aria-label="Account">
                                  <option value="">Account not set</option>
                                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                                </select>
                              )}
                            </ActionForm>
                            <ActionForm action={setWaiver.bind(null, c.id)} submitLabel="Save waiver" className="grid grid-cols-2 gap-2">
                              <input name="waived_amount" inputMode="decimal" defaultValue={c.waived || ""} placeholder="Waive $ (0 to remove)" className={inputBase} aria-label="Waived amount" />
                              <input name="reason" defaultValue={noteBy.get(c.id) ?? ""} placeholder="Private reason" className={inputBase} aria-label="Reason" />
                            </ActionForm>
                            <ActButton action={removeCharge.bind(null, c.id)} label="Remove this student from the fee" confirm="Yes, remove" />
                          </div>
                        </details>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="mt-3"><Empty>Nobody billed yet.</Empty></div>
        )}
      </section>

      {manage && unbilled.length > 0 && (
        <section className={`${panel} mt-8`}>
          <h2 className={sectionTitle}>Bill students</h2>
          <p className={`text-sm ${muted}`}>Each ticked student is billed {money(Number(s.amount))}. Untick anyone this doesn&apos;t apply to.</p>
          <ActionForm action={billStudents.bind(null, id)} submitLabel="Bill ticked students" className="mt-3">
            <div className="grid gap-1 sm:grid-cols-3">
              {unbilled.map((p) => (
                <label key={p.id as string} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="student" value={p.id as string} defaultChecked={s.applies_to === "all"} />
                  {(p.full_name as string) || (p.username as string)}
                  {p.grad_year ? <span className={`text-xs ${faint}`}>&apos;{String(p.grad_year).slice(2)}</span> : null}
                </label>
              ))}
            </div>
          </ActionForm>
        </section>
      )}

      {payments.length > 0 && (
        <section className="mt-8">
          <h2 className={sectionTitle}>Payments</h2>
          <ul className="mt-2 divide-y divide-[color:var(--p-border)] text-sm">
            {payments.map((p) => {
              const c = charges.find((x) => x.id === p.charge_id)!;
              return (
                <li key={p.id as string} className={`flex flex-wrap items-center gap-3 py-2 ${p.voided_at ? "line-through opacity-50" : ""}`}>
                  <span className="font-mono text-xs">{shortDate(p.paid_on as string, true)}</span>
                  <span className="min-w-0 flex-1">{c.studentName} · {PAY_METHODS.find((m) => m.key === p.method)?.label}{p.reference ? ` · ${p.reference}` : ""}
                    {p.recorded_by ? <span className={`text-xs ${faint}`}> · recorded by {names[p.recorded_by as string] ?? "a member"}</span> : null}</span>
                  <span className="font-mono tabular-nums">{money(Number(p.amount))}</span>
                  {manage && !p.voided_at && <ActButton action={voidPayment.bind(null, p.id as string)} label="Void" confirm="Yes, void" />}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {manage && (
        <section className={`${panel} mt-8`}>
          <h2 className={sectionTitle}>Edit fee</h2>
          <ActionForm action={updateSchedule.bind(null, id)} className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Name"><input name="name" required defaultValue={s.name as string} className={inputCls} /></Field>
            <Field label="Due"><input type="date" name="due_on" defaultValue={(s.due_on as string) ?? ""} className={inputCls} /></Field>
            <Field label="Fund">
              <select name="fund_id" defaultValue={(s.fund_id as string) ?? ""} className={inputCls}>
                <option value="">General fund</option>
                {ctx.funds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </Field>
            <Field label="Notes"><input name="notes" defaultValue={(s.notes as string) ?? ""} className={inputCls} /></Field>
            <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="archived" defaultChecked={!!s.archived_at} /> Archived (hidden, and not counted)</label>
          </ActionForm>
          <p className={`mt-2 text-xs ${muted}`}>The amount per student can&apos;t change after billing. Use a waiver for one student, or add another fee.</p>
        </section>
      )}
    </main>
  );
}
