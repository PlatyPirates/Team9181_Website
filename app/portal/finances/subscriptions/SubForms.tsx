"use client";
import { useState } from "react";
import Link from "next/link";
import ActionForm from "@/app/portal/sponsors/_components/ActionForm";
import { Field, btnGhost, inputCls, muted } from "@/app/portal/sponsors/_components/ui";
import { indentLabel } from "@/lib/finance";
import { CYCLES, KINDS, REMIND_OPTIONS, addMonths, remindLabel, type Subscription } from "@/lib/subscriptions";
import type { ActionState } from "./actions";

type Opt = { id: string; label: string; depth?: number; archived?: boolean };
type Action = (prev: ActionState, fd: FormData) => Promise<ActionState>;

/** Billing cycle: presets, or "Custom" with a number of months. Shared look with the Purchases form. */
export function CycleField({ value, name = "cycle_months", customName = "cycle_custom", label = "Billing cycle" }: {
  value: number; name?: string; customName?: string; label?: string;
}) {
  const preset = CYCLES.some((c) => c.months === value);
  const [mode, setMode] = useState(preset ? String(value) : "custom");
  return (
    <Field label={label} hint={mode === "custom" ? "How many months between charges or renewals." : undefined}>
      <span className="flex gap-2">
        <select name={name} value={mode} onChange={(e) => setMode(e.target.value)} className={inputCls}>
          {CYCLES.map((c) => <option key={c.months} value={c.months}>{c.label}</option>)}
          <option value="custom">Custom…</option>
        </select>
        {mode === "custom" && (
          <input name={customName} type="number" min={1} max={120} defaultValue={preset ? "" : value} placeholder="Months" aria-label="Months between renewals" className={`${inputCls} max-w-28`} />
        )}
      </span>
    </Field>
  );
}

export function SubForm({ action, sub, o, meId, submitLabel, cancelHref }: {
  action: Action;
  sub?: Subscription;
  o: { vendors: Opt[]; methods: Opt[]; members: Opt[]; categories: Opt[]; funds: Opt[] };
  meId: string;
  submitLabel: string;
  cancelHref?: string;
}) {
  const [kind, setKind] = useState(sub?.kind ?? "subscription");
  const [vendorId, setVendorId] = useState(sub?.vendor_id ?? "");
  const renewal = kind === "renewal";
  return (
    <ActionForm action={action} submitLabel={submitLabel} className="grid gap-4 sm:grid-cols-2"
      footer={cancelHref ? <Link href={cancelHref} className={btnGhost}>Cancel</Link> : undefined}>
      <fieldset className="sm:col-span-2">
        <legend className="font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">What kind?</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {KINDS.map((k) => (
            <label key={k.key} className="flex items-start gap-2 text-sm text-[color:var(--p-text)]">
              <input type="radio" name="kind" value={k.key} checked={kind === k.key} onChange={() => setKind(k.key)} className="mt-1" />
              <span><b>{k.label}</b><span className={`block text-xs ${muted}`}>{k.hint}</span></span>
            </label>
          ))}
        </div>
      </fieldset>

      <Field label="Name" wide>
        <input name="name" required maxLength={160} defaultValue={sub?.name} className={inputCls}
          placeholder={renewal ? "e.g. team9181.org domain" : "e.g. Claude Team plan"} />
      </Field>
      <Field label="Vendor" hint="From the Purchases vendor list, or type one below.">
        <select name="vendor_id" value={vendorId} onChange={(e) => setVendorId(e.target.value)} className={inputCls}>
          <option value="">Other / not listed</option>
          {o.vendors.filter((v) => !v.archived || v.id === vendorId).map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
        </select>
      </Field>
      {!vendorId ? (
        <Field label="Vendor name"><input name="vendor" maxLength={120} defaultValue={sub?.vendor ?? ""} className={inputCls} placeholder="e.g. Namecheap" /></Field>
      ) : <span className="hidden sm:block" />}

      <Field label="Cost per billing cycle">
        <input name="amount" required inputMode="decimal" defaultValue={sub ? String(sub.amount) : ""} placeholder="0.00" className={inputCls} />
      </Field>
      <CycleField value={sub?.cycle_months ?? (renewal ? 12 : 1)} key={sub ? "c" : kind} />

      <Field label={renewal ? "Expires / renews on" : "Next charge on"}>
        <input type="date" name="next_due" required defaultValue={sub?.next_due ?? ""} className={inputCls} />
      </Field>
      <Field label="Started on" hint="Optional, for the record.">
        <input type="date" name="started_on" defaultValue={sub?.started_on ?? ""} className={inputCls} />
      </Field>

      <label className="flex items-start gap-2 text-sm text-[color:var(--p-text)] sm:col-span-2">
        <input type="checkbox" name="auto_renew" defaultChecked={sub ? sub.auto_renew : !renewal} className="mt-1" key={sub ? "a" : kind} />
        <span><b>Renews automatically</b><span className={`block text-xs ${muted}`}>
          On: the card is charged by itself and the date rolls forward; we remind you in case it should be cancelled.
          Off: someone has to renew it, and it shows as overdue once the date passes.</span></span>
      </label>

      <Field label="Owner" hint="Who looks after it. They get the reminders too.">
        <select name="owner_id" defaultValue={sub ? sub.owner_id ?? "" : meId} className={inputCls}>
          <option value="">Nobody in particular</option>
          {o.members.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
      </Field>
      <Field label="Remind">
        <select name="remind_days" defaultValue={String(sub?.remind_days ?? (renewal ? 30 : 7))} className={inputCls} key={sub ? "r" : kind}>
          {REMIND_OPTIONS.map((d) => <option key={d} value={d}>{remindLabel(d)}</option>)}
        </select>
      </Field>

      <Field label="Account / login" hint="Which account it's under, e.g. team@platypirates.org. Never a password.">
        <input name="account_login" maxLength={200} defaultValue={sub?.account_login ?? ""} className={inputCls} autoComplete="off" />
      </Field>
      <Field label="Manage / cancel link">
        <input name="manage_url" maxLength={500} defaultValue={sub?.manage_url ?? ""} placeholder="https://" className={inputCls} />
      </Field>

      <Field label="Paid with">
        <select name="method_id" defaultValue={sub?.method_id ?? ""} className={inputCls}>
          <option value="">—</option>
          {o.methods.filter((m) => !m.archived || m.id === sub?.method_id).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
      </Field>
      <Field label="Category" hint="Used when a renewal is recorded in the Ledger.">
        <select name="category_id" defaultValue={sub?.category_id ?? ""} className={inputCls}>
          <option value="">—</option>
          {o.categories.map((c) => <option key={c.id} value={c.id}>{indentLabel({ label: c.label, depth: c.depth ?? 0 })}</option>)}
        </select>
      </Field>
      <Field label="Paid from">
        <select name="fund_id" defaultValue={sub?.fund_id ?? ""} className={inputCls}>
          <option value="">General (unrestricted)</option>
          {o.funds.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
        </select>
      </Field>
      <span className="hidden sm:block" />
      <Field label="Notes" wide>
        <textarea name="notes" rows={2} maxLength={2000} defaultValue={sub?.notes ?? ""} className={inputCls} placeholder="Plan, seats, what it's used for…" />
      </Field>
    </ActionForm>
  );
}

/** "It renewed": date paid, amount, new next date (defaults to one cycle later), optional Ledger entry. */
export function RenewForm({ action, sub, canRecord, categories }: {
  action: Action; sub: Subscription; canRecord: boolean; categories: Opt[];
}) {
  const [record, setRecord] = useState(canRecord);
  const suggested = sub.next_due ? addMonths(sub.next_due, sub.cycle_months) : "";
  return (
    <ActionForm action={action} submitLabel="Mark renewed" className="grid gap-3 sm:grid-cols-3">
      <Field label="Paid on"><input type="date" name="paid_on" defaultValue={new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" })} className={inputCls} /></Field>
      <Field label="Amount"><input name="amount" inputMode="decimal" defaultValue={String(sub.amount)} className={inputCls} /></Field>
      <Field label="Next date"><input type="date" name="next_due" defaultValue={suggested} className={inputCls} /></Field>
      {canRecord && (
        <label className="flex items-center gap-2 text-sm text-[color:var(--p-text)] sm:col-span-3">
          <input type="checkbox" name="record" checked={record} onChange={(e) => setRecord(e.target.checked)} /> Also record the payment in the Ledger
        </label>
      )}
      {record && canRecord && !sub.category_id && (
        <Field label="Ledger category">
          <select name="category_id" className={inputCls} defaultValue="">
            <option value="">Pick a category…</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{indentLabel({ label: c.label, depth: c.depth ?? 0 })}</option>)}
          </select>
        </Field>
      )}
      <Field label="Note" wide><input name="note" maxLength={500} className={inputCls} placeholder="Optional" /></Field>
    </ActionForm>
  );
}

export function CancelForm({ action }: { action: Action }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="text-sm text-[color:var(--p-error-text)] underline">Cancel this subscription…</button>;
  return (
    <ActionForm action={action} submitLabel="Mark cancelled" className="grid gap-3 sm:grid-cols-2"
      footer={<button type="button" className="text-sm underline" onClick={() => setOpen(false)}>Keep it</button>}>
      <Field label="Works until" hint="Last day of service, if you know it."><input type="date" name="ends_on" className={inputCls} /></Field>
      <Field label="Why?"><input name="note" maxLength={500} className={inputCls} placeholder="e.g. switched to the free plan" /></Field>
    </ActionForm>
  );
}
