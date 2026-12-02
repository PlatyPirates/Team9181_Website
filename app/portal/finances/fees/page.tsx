import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { loadCharges, myCharges, pendingRequests, requireFin } from "@/lib/finance-server";
import { APPLIES_TO, money, nextSeason, prevSeason, seasonLabel, shortDate } from "@/lib/finance";
import SeasonPicker from "@/app/portal/sponsors/_components/SeasonPicker";
import ActionForm from "@/app/portal/sponsors/_components/ActionForm";
import { createSchedule } from "../actions";
import { Empty, Field, FinNav, PageHead, inputCls, linkCls, muted, panel, sectionTitle, faint } from "../_components/ui";

export const metadata: Metadata = { title: "Fees · Finances" };

export default async function FeesPage({ searchParams }: { searchParams: Promise<{ season?: string }> }) {
  const ctx = await requireFin("/portal/finances/fees");
  const sp = await searchParams;
  const sb = await createClient();
  const manage = ctx.can("manage_fees");
  const seeAll = manage || ctx.can("view_fees");
  const [mine, pending] = await Promise.all([myCharges(ctx), pendingRequests(ctx)]);
  const seasons = [nextSeason(ctx.currentSeason), ctx.currentSeason];
  for (let s = ctx.currentSeason; s > "2023-24"; ) { s = prevSeason(s); seasons.push(s); }
  const season = sp.season && seasons.includes(sp.season) ? sp.season : ctx.currentSeason;

  const { data: schedules } = seeAll
    ? await sb.from("fin_fee_schedules").select("*").eq("season", season).order("due_on", { nullsFirst: false }).order("name")
    : { data: [] };
  const charges = seeAll ? await loadCharges(sb, { season }) : [];
  const bySchedule = new Map<string, typeof charges>();
  for (const c of charges) bySchedule.set(c.scheduleId, [...(bySchedule.get(c.scheduleId) ?? []), c]);

  return (
    <main className="mx-auto max-w-[1100px] px-6 py-10">
      <PageHead eyebrowText="FIN · Fees" title="Student fees" actions={seeAll ? <SeasonPicker seasons={seasons} value={season} /> : null}>
        {seeAll ? "Dues and other fees, who has paid, and who has a waiver. Payments feed the Student fees stream on the Sankey." : "What you or your student owe, and what's been paid."}
      </PageHead>
      <FinNav active="fees" can={ctx.can} pending={pending} />

      {mine.length > 0 && (
        <section className={`${panel} mt-6`}>
          <h2 className={sectionTitle}>{new Set(mine.map((m) => m.studentId)).size > 1 ? "Your family" : "You"}</h2>
          <ul className="mt-2 divide-y divide-[color:var(--p-border)] text-sm">
            {mine.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{c.studentName !== "Student" && mine.some((m) => m.studentId !== c.studentId) ? <b>{c.studentName} · </b> : null}{c.schedule} <span className={faint}>{seasonLabel(c.season)}{c.dueOn ? ` · due ${shortDate(c.dueOn, true)}` : ""}</span></span>
                <span className="font-mono tabular-nums">{c.owed ? <b>{money(c.owed)} owed</b> : <span className={muted}>Paid</span>}{c.waived > 0 && <span className={`ml-2 text-xs ${faint}`}>{money(c.waived)} waived</span>}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!seeAll && !mine.length && <div className="mt-6"><Empty>No fees billed to you.</Empty></div>}

      {seeAll && (
        <section className="mt-8">
          <h2 className={sectionTitle}>{seasonLabel(season)} fees</h2>
          {(schedules ?? []).length ? (
            <ul className="mt-3 grid gap-3">
              {(schedules ?? []).map((s) => {
                const list = bySchedule.get(s.id as string) ?? [];
                const due = list.reduce((a, c) => a + c.amountDue - c.waived, 0);
                const paid = list.reduce((a, c) => a + c.paid, 0);
                const waived = list.reduce((a, c) => a + c.waived, 0);
                const owing = list.filter((c) => c.owed > 0).length;
                const pct = due ? (paid / due) * 100 : 0;
                return (
                  <li key={s.id as string}>
                    <Link href={`/portal/finances/fees/${s.id}`} className={`${panel} block hover:border-[color:var(--p-border-strong)] ${s.archived_at ? "opacity-60" : ""}`}>
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-semibold">{s.name as string} <span className={`font-mono text-sm ${muted}`}>{money(Number(s.amount))} each</span></span>
                        <span className={`text-xs ${muted}`}>{s.due_on ? `Due ${shortDate(s.due_on as string, true)}` : "No due date"}{s.archived_at ? " · archived" : ""}</span>
                      </div>
                      <div className="mt-2 flex h-3 overflow-hidden rounded-full bg-[color:var(--p-border)]" aria-label={`${Math.round(pct)}% collected`}>
                        <div className="h-full bg-[#0f766e]" style={{ width: `${pct}%` }} />
                      </div>
                      <div className={`mt-1.5 flex flex-wrap gap-x-4 text-xs ${muted}`}>
                        <span>{list.length} billed</span>
                        <span>{money(paid)} of {money(due)} collected ({Math.round(pct)}%)</span>
                        <span>{owing} still owe</span>
                        {waived > 0 && <span>{money(waived)} waived</span>}
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="mt-3"><Empty>No fees set up for {seasonLabel(season)} yet.</Empty></div>
          )}
        </section>
      )}

      {manage && (
        <section className={`${panel} mt-8`}>
          <h2 className={sectionTitle}>Add a fee</h2>
          <p className={`text-sm ${muted}`}>Create the fee, then open it to bill students.</p>
          <ActionForm action={createSchedule} resetOnSave submitLabel="Add fee" className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Name"><input name="name" required maxLength={120} className={inputCls} placeholder="Season dues" /></Field>
            <Field label="Amount per student ($)"><input name="amount" required inputMode="decimal" className={inputCls} placeholder="300" /></Field>
            <Field label="Season">
              <select name="season" defaultValue={season} className={inputCls}>{seasons.map((s) => <option key={s} value={s}>{seasonLabel(s)}</option>)}</select>
            </Field>
            <Field label="Due"><input type="date" name="due_on" className={inputCls} /></Field>
            <Field label="Who it's for">
              <select name="applies_to" className={inputCls}>{APPLIES_TO.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}</select>
            </Field>
            <Field label="Fund" hint="Leave as General unless the fee is set aside for something.">
              <select name="fund_id" className={inputCls}>
                <option value="">General fund</option>
                {ctx.funds.filter((f) => !f.archived_at).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </Field>
            <Field label="Notes" wide><input name="notes" maxLength={1000} className={inputCls} placeholder="e.g. Covers registration, shirt and snacks" /></Field>
          </ActionForm>
          <p className={`mt-2 text-xs ${muted}`}>Families who need help can get a full or partial waiver. The reason stays private to people who manage fees. <Link className={linkCls} href="/portal/finances/admin/settings">Accounts</Link> are set in Settings.</p>
        </section>
      )}
    </main>
  );
}
