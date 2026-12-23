"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { uploadFile } from "@/lib/files-client";
import { fileType, shrinkPhoto } from "@/lib/receipt-photo";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { indentLabel } from "@/lib/finance";
import { attachReceipt, deleteEntry, setEntryCategory, type ActionState } from "../actions";
import { Field, btnCta, btnSmall, errorBox, inputCls, inputBase, muted } from "@/app/portal/sponsors/_components/ui";

export type Opt = { id: string; label: string; depth?: number };

export function CategorySelect({ name = "category_id", options, value, required, className }: {
  name?: string; options: Opt[]; value?: string | null; required?: boolean; className?: string;
}) {
  return (
    <select name={name} defaultValue={value ?? ""} required={required} className={className ?? inputCls}>
      <option value="">Pick a category…</option>
      {options.map((o) => <option key={o.id} value={o.id}>{indentLabel({ label: o.label, depth: o.depth ?? 0 })}</option>)}
    </select>
  );
}

/** Change one ledger row's category right in the table (for sorting out imported rows). */
export function CategorizeSelect({ kind, id, value, options }: { kind: "expense" | "income"; id: string; value: string; options: Opt[] }) {
  const [v, setV] = useState(value);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-1">
      <select aria-label="Category" className={`${inputBase} max-w-[200px] py-0.5 text-xs`} value={v} disabled={pending}
        onChange={(e) => {
          const next = e.target.value;
          const before = v;
          setV(next);
          start(async () => {
            const r = await setEntryCategory(kind, id, next);
            if (r.error) { setV(before); setMsg(r.error); } else setMsg(null);
          });
        }}>
        {options.map((o) => <option key={o.id} value={o.id}>{indentLabel({ label: o.label, depth: o.depth ?? 0 })}</option>)}
      </select>
      {msg && <span className="text-xs text-[color:var(--p-error-text)]" role="alert">{msg}</span>}
    </span>
  );
}

export function DeleteEntry({ kind, id, after, label = "Delete" }: { kind: "expense" | "income"; id: string; after?: string; label?: string }) {
  const [sure, setSure] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <span className="inline-flex items-center gap-2">
      {!sure ? (
        <button type="button" className={btnSmall} onClick={() => setSure(true)}>{label}</button>
      ) : (
        <>
          <button type="button" className={`${btnSmall} !border-[color:var(--p-error-border)] !text-[color:var(--p-error-text)]`} disabled={pending}
            onClick={() => start(async () => {
              const r = await deleteEntry(kind, id);
              if (r.error) setMsg(r.error);
              else if (after) router.push(after);
              else router.refresh();
            })}>
            {pending ? "Deleting…" : "Yes, delete it"}
          </button>
          <button type="button" className={btnSmall} onClick={() => setSure(false)}>Keep</button>
        </>
      )}
      {msg && <span className="text-xs text-[color:var(--p-error-text)]">{msg}</span>}
    </span>
  );
}

async function uploadReceipt(expenseId: string, picked: File): Promise<string | null> {
  const f = await shrinkPhoto(picked);
  const safe = f.name.replace(/[^\w.\-]+/g, "_").slice(-80) || "receipt";
  const path = `receipts/${expenseId}/${crypto.randomUUID()}-${safe}`;
  const { error } = await uploadFile("finance", path, f, { contentType: fileType(f) });
  if (error) return error.message;
  const r = await attachReceipt(expenseId, path);
  return r.error ?? null;
}

export function ReceiptBox({ expenseId, url, canEdit }: { expenseId: string; url: string | null; canEdit: boolean }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      {url ? <a href={url} target="_blank" rel="noreferrer" className="text-[color:var(--p-accent)] underline">Open receipt</a> : <span className={muted}>No receipt yet.</span>}
      {canEdit && (
        <label className={`${btnSmall} cursor-pointer`}>
          {busy ? "Uploading…" : url ? "Replace" : "Upload receipt"}
          <input type="file" className="sr-only" accept="image/*,application/pdf" disabled={busy}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              if (f.size > 25 * 1024 * 1024) { setMsg("That file is over 25 MB."); return; }
              setBusy(true);
              const err = await uploadReceipt(expenseId, f);
              setBusy(false);
              setMsg(err);
              if (!err) router.refresh();
            }} />
        </label>
      )}
      {canEdit && url && (
        <button type="button" className={btnSmall} onClick={async () => { const r = await attachReceipt(expenseId, null); setMsg(r.error ?? null); router.refresh(); }}>Remove</button>
      )}
      {msg && <span className="text-xs text-[color:var(--p-error-text)]" role="alert">{msg}</span>}
    </div>
  );
}

/**
 * Expense or income form. After the first save of a new expense it uploads the receipt
 * (the row has to exist first so the storage rule can check it), then goes to `done`.
 */
export function EntryForm({ kind, action, values, categories, funds, accounts, members, done, submitLabel, request }: {
  kind: "expense" | "income";
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  values?: Record<string, string | null | undefined>;
  categories: Opt[];
  funds: Opt[];
  accounts: Opt[];
  members?: Opt[];
  done: string;
  submitLabel?: string;
  /** Reimbursement request form: fewer fields. */
  request?: boolean;
}) {
  const [state, submit, pending] = useKeptActionState<ActionState, FormData>(action, {});
  const [file, setFile] = useState<File | null>(null);
  const [upErr, setUpErr] = useState<string | null>(null);
  const [paidBy, setPaidBy] = useState(values?.paid_by ?? (request ? "person" : "team"));
  const router = useRouter();
  const handled = useRef<number | undefined>(undefined);
  const v = (k: string) => values?.[k] ?? "";
  useEffect(() => {
    if (!state.ok || !state.id || handled.current === state.savedAt) return;
    handled.current = state.savedAt;
    (async () => {
      if (kind === "expense" && file) {
        const err = await uploadReceipt(state.id!, file);
        if (err) { setUpErr(`Saved, but the receipt didn't upload: ${err}`); return; }
      }
      router.push(done);
      router.refresh();
    })();
  }, [state, file, kind, done, router]);
  const today = new Date().toLocaleDateString("en-CA");
  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <Field label="Amount ($)"><input name="amount" inputMode="decimal" required defaultValue={v("amount")} className={inputCls} placeholder="0.00" /></Field>
      {kind === "expense" ? (
        <Field label={request ? "Date bought" : "Date spent"}><input type="date" name="spent_on" required defaultValue={v("spent_on") || today} className={inputCls} /></Field>
      ) : (
        <Field label="Date received"><input type="date" name="received_on" required defaultValue={v("received_on") || today} className={inputCls} /></Field>
      )}
      {kind === "expense" ? (
        <>
          <Field label="What it was for" wide><input name="description" required maxLength={300} defaultValue={v("description")} className={inputCls} placeholder="e.g. NEO motors and gearboxes" /></Field>
          <Field label="Store or vendor"><input name="vendor" maxLength={200} defaultValue={v("vendor")} className={inputCls} placeholder="e.g. REV Robotics" /></Field>
        </>
      ) : (
        <>
          <Field label="From (person, business or event)"><input name="source_name" maxLength={200} defaultValue={v("source_name")} className={inputCls} placeholder="e.g. Fall bake sale" /></Field>
          <Field label="Description"><input name="description" maxLength={300} defaultValue={v("description")} className={inputCls} /></Field>
        </>
      )}
      <Field label="Category" hint={request ? "Your best guess is fine. The treasurer can change it." : undefined}>
        <CategorySelect options={categories} value={v("category_id")} required />
      </Field>
      {!request && (
        <>
          <Field label="Fund" hint="Leave as General unless a restricted grant pays for it.">
            <select name="fund_id" defaultValue={v("fund_id")} className={inputCls}>
              <option value="">General fund</option>
              {funds.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </select>
          </Field>
          <Field label="Account">
            <select name="account_id" defaultValue={v("account_id")} className={inputCls}>
              <option value="">Not set</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
            </select>
          </Field>
        </>
      )}
      {kind === "expense" && (
        <>
          <Field label="Who paid">
            <select name="paid_by" value={paidBy} onChange={(e) => setPaidBy(e.target.value)} className={inputCls}>
              <option value="team">{request ? "Nobody yet: the team should buy it" : "The team paid directly"}</option>
              <option value="person">{request ? "I paid and need paying back" : "A person paid and gets paid back"}</option>
            </select>
          </Field>
          {!request && paidBy === "person" && (
            <>
              <Field label="Pay back">
                <select name="reimburse_to" defaultValue={v("reimburse_to")} className={inputCls}>
                  <option value="">Pick a person…</option>
                  {(members ?? []).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
              </Field>
              <Field label="Paid back on" hint="Leave empty until they're paid back."><input type="date" name="reimbursed_on" defaultValue={v("reimbursed_on")} className={inputCls} /></Field>
            </>
          )}
          {!request && values?.status && (
            <Field label="Status">
              <select name="status" defaultValue={v("status")} className={inputCls}>
                <option value="paid">Paid</option>
                <option value="approved">Approved, not paid</option>
                <option value="requested">Requested</option>
                <option value="declined">Declined</option>
                <option value="void">Void (doesn&apos;t count)</option>
              </select>
            </Field>
          )}
          {!values?.id && (
            <Field label="Receipt (photo or PDF)" hint="Up to 25 MB.">
              <input type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm" />
            </Field>
          )}
        </>
      )}
      <Field label="Notes" wide><textarea name="notes" rows={2} maxLength={2000} defaultValue={v("notes")} className={inputCls} /></Field>
      {(state.error || upErr) && <p className={`${errorBox} sm:col-span-2`} role="alert">{state.error ?? upErr}</p>}
      <div className="flex items-center gap-3 sm:col-span-2">
        <button type="submit" className={btnCta} disabled={pending}>{pending ? "Saving…" : submitLabel ?? "Save"}</button>
        {state.ok && !pending && <span className={`text-sm ${muted}`} role="status">{state.message ?? "Saved"}</span>}
      </div>
    </form>
  );
}

/** A one-click button for a bound server action, with an optional "are you sure" step. */
export function ActButton({ action, label, confirm, className }: { action: () => Promise<ActionState>; label: string; confirm?: string; className?: string }) {
  const [sure, setSure] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = () => start(async () => {
    const r = await action();
    if (r.error) setMsg(r.error); else { setMsg(null); setSure(false); router.refresh(); }
  });
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {confirm && !sure ? (
        <button type="button" className={className ?? btnSmall} onClick={() => setSure(true)}>{label}</button>
      ) : (
        <>
          <button type="button" className={className ?? btnSmall} onClick={run} disabled={pending}>{pending ? "…" : confirm ? confirm : label}</button>
          {confirm && <button type="button" className={btnSmall} onClick={() => setSure(false)}>Cancel</button>}
        </>
      )}
      {msg && <span className="text-xs text-[color:var(--p-error-text)]" role="alert">{msg}</span>}
    </span>
  );
}
