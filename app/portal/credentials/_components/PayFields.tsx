"use client";
import Link from "next/link";
import { dateLabel, type CredSub } from "@/lib/credentials";
import { CYCLES } from "@/lib/subscriptions";
import { Field, inputCls, linkCls, muted } from "@/app/portal/inventory/_components/ui";

export type PayDraft = { is: "none" } | { is: "id"; id: string } | ({ is: "new" } & Partial<typeof NEW_PAY>);
export const NEW_PAY = { kind: "subscription", amount: "", cycle_months: "12", next_due: "", auto_renew: true };

/** What an account costs and when it renews or runs out. It's kept in Finances > Subscriptions & Renewals, which sends the reminders. */
export function PayFields({ value, onChange, canAdd, subs }: { value: PayDraft; onChange: (v: PayDraft) => void; canAdd: boolean; subs: CredSub[] }) {
  const n = value.is === "new" ? { ...NEW_PAY, ...value } : null;
  const put = (v: Partial<typeof NEW_PAY>) => onChange({ ...(n ?? NEW_PAY), ...v, is: "new" });
  const pick = value.is === "id" ? value.id : value.is;
  return (
    <div className="grid min-w-0 gap-2">
      <Field label="Payments and dates">
        <select value={pick} onChange={(e) => { const v = e.target.value; if (v === "new") put({}); else onChange(v === "none" ? { is: "none" } : { is: "id", id: v }); }} className={inputCls}>
          <option value="none">Nothing to pay, and it doesn&apos;t expire</option>
          {canAdd && <option value="new">+ Add a payment or an expiry date</option>}
          {subs.length > 0 && <optgroup label="Already in Finances">{subs.map((s) => <option key={s.id} value={s.id}>{s.name}{s.next_due ? ` (${dateLabel(s.next_due)})` : ""}</option>)}</optgroup>}
        </select>
      </Field>
      {n && (
        <div className="grid gap-2 rounded-lg border border-[color:var(--p-border)] p-2 sm:grid-cols-2">
          <Field label="What is it">
            <select value={n.kind} onChange={(e) => put({ kind: e.target.value, auto_renew: e.target.value === "subscription" })} className={inputCls}>
              <option value="subscription">A repeating payment</option>
              <option value="renewal">Something that expires</option>
            </select>
          </Field>
          <Field label={n.kind === "renewal" ? "Expires on" : "Next payment on"}><input type="date" required value={n.next_due} onChange={(e) => put({ next_due: e.target.value })} className={inputCls} /></Field>
          <Field label="Cost each time" hint="0 if it's free."><input required inputMode="decimal" pattern="\d{1,9}(\.\d{1,2})?" title="A number, like 20 or 11.98" value={n.amount} onChange={(e) => put({ amount: e.target.value.replace(/[$,\s]/g, "") })} className={inputCls} /></Field>
          <Field label="How often"><select value={n.cycle_months} onChange={(e) => put({ cycle_months: e.target.value })} className={inputCls}>{CYCLES.map((c) => <option key={c.months} value={c.months}>{c.label}</option>)}</select></Field>
          <label className="flex cursor-pointer items-center gap-2 text-sm text-[color:var(--p-text)] sm:col-span-2"><input type="checkbox" className="size-4" checked={n.auto_renew} onChange={(e) => put({ auto_renew: e.target.checked })} />It renews by itself</label>
          <p className={`text-xs sm:col-span-2 ${muted}`}>This adds it to Finances under this account&apos;s name. People who can see Finances will see it there and on the Calendar.</p>
        </div>
      )}
      {value.is === "id" && <p className={`text-xs ${muted}`}>To change the cost or the date, <Link href={`/portal/finances/subscriptions/${value.id}`} className={linkCls}>open it in Finances</Link>.</p>}
      {value.is !== "id" && <p className={`text-xs ${muted}`}>Buying something new? <Link href="/portal/purchases/new" className={linkCls}>Ask for it in Purchases</Link>. Once it&apos;s approved, you can pick it here.</p>}
    </div>
  );
}
