"use client";
import { useEffect, useRef, useState } from "react";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { saveSection, type SaveState } from "@/app/portal/profile/actions";
import { MONTHS, formatValue, selectOptions, type Field, type SectionKey } from "@/lib/profile";
import { btnCta, btnGhost, btnSmall, card, errorBox, inputCls, labelCls, muted } from "./styles";

export interface CardField extends Field {
  editable: boolean;
}

interface Props {
  subjectId: string;
  sectionKey: SectionKey;
  title: string;
  note?: string | null;
  tag?: string | null;
  fields: CardField[];
  values: Record<string, unknown>;
  names: Record<string, string>;
  missing?: string[];
  /** Part of the "finish your profile" walk-through: opens in edit mode and checks required fields. */
  guided?: { step: number; total: number; last: boolean } | null;
  /** An account detail (username, sign-in email) shown greyed out, with its own "change" panel. */
  account?: AccountItem | null;
}

export interface AccountItem {
  label: string;
  value: string;
  /** Why it's greyed out, shown in the edit form. */
  lockedNote: string;
  changeLabel: string;
  changeId: string;
  open?: boolean;
  change: React.ReactNode;
}

/** Loud red "Needed" badge, same in light and dark themes. */
export function NeededBadge({ small = false }: { small?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-md bg-[#b91c1c] px-2 py-0.5 text-[0.72rem] font-bold uppercase tracking-wide text-white shadow-sm ${small ? "ml-2 align-middle text-[0.62rem]" : ""}`}>
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="currentColor">
        <path d="M8 1.5 15 14H1L8 1.5Zm-.75 4.5v4h1.5V6h-1.5Zm0 5.25v1.5h1.5v-1.5h-1.5Z" />
      </svg>
      Needed
    </span>
  );
}

export const isFieldMissing = (f: Pick<CardField, "short" | "label">, missing?: string[]) => !!missing?.includes(f.short ?? f.label);

export default function SectionCard({ subjectId, sectionKey, title, note, tag, fields, values, names, missing, guided, account }: Props) {
  const [editing, setEditing] = useState(!!guided);
  const [state, action, pending] = useKeptActionState<SaveState, FormData>(saveSection.bind(null, subjectId, sectionKey), {});
  const canEdit = fields.some((f) => f.editable);
  const missingHere = fields.filter((f) => isFieldMissing(f, missing)).length;

  // Close the form after a successful save (adjusting state during render).
  const [seenSave, setSeenSave] = useState(state.savedAt);
  if (state.savedAt !== seenSave) {
    setSeenSave(state.savedAt);
    if (state.ok && !guided) setEditing(false);
  }

  // Walk-through: bring this step into view and put the cursor in the first empty required field.
  const ref = useRef<HTMLElement>(null);
  const guidedStep = guided?.step ?? 0;
  useEffect(() => {
    if (!guidedStep || !ref.current) return;
    const el = ref.current;
    if (guidedStep > 1) el.scrollIntoView({ behavior: "smooth", block: "start" });
    const first = el.querySelector<HTMLElement>("[data-missing='true'] input:not([type=hidden]), [data-missing='true'] select, [data-missing='true'] textarea");
    first?.focus({ preventScroll: true });
  }, [guidedStep]);

  return (
    <section
      id={guided ? `${sectionKey}-step` : sectionKey}
      ref={ref}
      className={`${card} scroll-mt-24 p-5 ${guided ? "relative z-10 border-2 border-[color:var(--p-accent)] shadow-[0_0_0_4px_var(--p-accent),0_18px_40px_rgba(0,0,0,0.35)]" : ""}`}
    >
      <header className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          {guided ? (
            <p className="mb-1 font-mono text-[0.68rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">
              Next up · step {guided.step} of {guided.total}
            </p>
          ) : null}
          <h2 className="flex flex-wrap items-center gap-2 font-display text-xl font-extrabold text-[color:var(--p-text)]">
            {title}
            {missingHere > 0 ? (
              <span className="rounded-full bg-[#b91c1c] px-2 py-0.5 font-sans text-[0.7rem] font-bold text-white">
                {missingHere} needed
              </span>
            ) : null}
          </h2>
          {note ? (
            <p className={`mt-0.5 flex items-start gap-1 text-xs ${muted}`}>
              <LockIcon /> {note}
            </p>
          ) : null}
          {tag ? (
            <p className="mt-1.5 inline-block rounded-full bg-[color:var(--p-hint-bg)] px-2 py-0.5 text-[0.7rem] text-[color:var(--p-text-muted)]">{tag}</p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          {canEdit && !editing && !guided ? (
            <button type="button" className={btnSmall} onClick={() => setEditing(true)}>
              Edit
            </button>
          ) : null}
        </div>
      </header>

      {!editing ? (
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          {account ? (
            <div className="sm:col-span-2">
              <AccountField item={account} />
            </div>
          ) : null}
          {fields.map((f) => {
            const shown = formatValue(f, values, names);
            const isMissing = isFieldMissing(f, missing);
            return (
              <div key={f.key} className={f.type === "textarea" || f.type === "consent" || f.type === "yesno" ? "sm:col-span-2" : ""}>
                <dt className={`font-mono text-[0.62rem] uppercase tracking-[0.14em] ${isMissing && !shown ? "font-bold text-[color:var(--p-text)]" : "text-[color:var(--p-text-faint)]"}`}>{f.label}</dt>
                <dd className={`mt-1 whitespace-pre-line ${shown ? "text-[color:var(--p-text)]" : muted}`}>
                  {shown ?? (isMissing ? <NeededBadge /> : "—")}
                </dd>
              </div>
            );
          })}
        </dl>
      ) : (
        <>
        {/* Outside the form: the change panels hold forms of their own. */}
        {account ? (
          <div className="mb-4">
            <AccountField item={account} showNote />
          </div>
        ) : null}
        <form onSubmit={action} className="space-y-4">
          {guided ? <input type="hidden" name="_guided" value="1" /> : null}
          {guided ? (
            <p className={`text-sm ${muted}`}>
              Fields marked <span className="text-[color:var(--p-error-text)]">*</span> are required. The rest are optional.
            </p>
          ) : null}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {fields.map((f) => (
              <FieldInput key={f.key} f={f} values={values} missing={isFieldMissing(f, missing)} guided={!!guided} />
            ))}
          </div>
          {state.error ? <p role="alert" className={errorBox}>{state.error}</p> : null}
          <div className="flex gap-2">
            <button className={btnCta} disabled={pending}>
              {pending ? "Saving…" : guided ? (guided.last ? "Save and finish" : "Save and continue →") : "Save"}
            </button>
            {!guided ? (
              <button type="button" className={btnGhost} onClick={() => setEditing(false)} disabled={pending}>
                Cancel
              </button>
            ) : null}
          </div>
        </form>
        </>
      )}
    </section>
  );
}

/**
 * A sign-in detail (username, email): shown greyed out because it isn't edited with the
 * rest of the card, with its own "Change …" link right under it that opens the change form.
 */
function AccountField({ item, showNote = false }: { item: AccountItem; showNote?: boolean }) {
  const [open, setOpen] = useState(!!item.open);
  const panel = `${item.changeId}-panel`;
  return (
    <div id={item.changeId} className="scroll-mt-24">
      <span className={labelCls}>{item.label}</span>
      <div
        aria-disabled="true"
        className={`${inputCls} flex cursor-not-allowed items-center gap-1.5 opacity-60 select-all`}
        title={item.lockedNote}
      >
        <LockIcon /> <span className="truncate">{item.value}</span>
      </div>
      {showNote ? <span className={`mt-1 block text-xs ${muted}`}>{item.lockedNote}</span> : null}
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => setOpen((o) => !o)}
        className="mt-1.5 inline-flex items-center gap-1 text-sm font-semibold text-[color:var(--p-accent)] underline-offset-2 hover:underline"
      >
        {item.changeLabel}
        <span aria-hidden="true" className={`transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
      </button>
      {open ? (
        <div id={panel} className="mt-2 rounded-lg border border-[color:var(--p-border)] bg-[color:var(--p-hint-bg)] p-4 text-sm">
          {item.change}
        </div>
      ) : null}
    </div>
  );
}

function FieldInput({ f, values, missing = false, guided = false }: { f: CardField; values: Record<string, unknown>; missing?: boolean; guided?: boolean }) {
  const v = values[f.key];
  const wide = f.type === "textarea" || f.type === "multi" || f.type === "consent" || f.type === "yesno" || f.type === "birthday";
  const req = !!f.required?.length;
  // In the walk-through the browser also stops an empty required field before it's sent.
  const must = guided && req;
  const neededTag = missing ? <NeededBadge small /> : null;
  const label = (
    <span className={labelCls}>
      {f.label}
      {req ? <span className="text-[color:var(--p-error-text)]"> *</span> : null}
      {neededTag}
    </span>
  );
  const hint = f.hint ? <span className={`mt-1 block text-xs ${muted}`}>{f.hint}</span> : null;
  const wrap = (children: React.ReactNode) => (
    <div
      data-missing={missing ? "true" : undefined}
      className={`${wide ? "sm:col-span-2" : ""} ${missing ? "rounded-lg border-l-4 border-[#b91c1c] bg-[color:var(--p-hint-bg)] py-1.5 pl-3 pr-1.5" : ""}`}
    >
      {children}
    </div>
  );

  if (!f.editable) {
    return wrap(
      <div>
        {label}
        <p className={`text-sm ${muted}`}>{formatValue(f, values, {}) ?? "—"} <span className="text-xs">(set by a Lead)</span></p>
      </div>,
    );
  }

  switch (f.type) {
    case "textarea":
      return wrap(
        <label className="block">
          {label}
          <textarea name={f.key} defaultValue={(v as string) ?? ""} rows={3} maxLength={f.max} className={inputCls} />
          {hint}
        </label>,
      );
    case "select": {
      const options = selectOptions(f);
      return wrap(
        <label className="block">
          {label}
          <select name={f.key} defaultValue={v === null || v === undefined ? "" : String(v)} required={must} className={inputCls}>
            <option value="">{f.placeholder ?? "—"}</option>
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          {hint}
        </label>,
      );
    }
    case "multi": {
      const on = new Set(Array.isArray(v) ? (v as string[]) : []);
      return wrap(
        <fieldset>
          <legend className={labelCls}>{f.label}</legend>
          <div className="flex flex-wrap gap-2">
            {(f.options ?? []).map((o) => (
              <label
                key={o.value}
                className="flex cursor-pointer items-center gap-1.5 rounded-full border border-[color:var(--p-border)] px-3 py-1 text-sm has-[:checked]:border-[color:var(--p-accent)] has-[:checked]:bg-[color:var(--p-hint-bg)]"
              >
                <input type="checkbox" name={f.key} value={o.value} defaultChecked={on.has(o.value)} />
                {o.label}
              </label>
            ))}
          </div>
          {hint}
        </fieldset>,
      );
    }
    case "checkbox":
      return wrap(
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name={f.key} defaultChecked={!!v} />
          {f.label}
        </label>,
      );
    case "consent":
      return wrap(
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name={f.key} defaultChecked={typeof v === "string"} required={must} className="mt-1" />
          <span>
            {f.label}
            {req ? <span className="text-[color:var(--p-error-text)]"> *</span> : null}
            {neededTag}
          </span>
        </label>,
      );
    case "yesno":
      return wrap(
        <fieldset>
          <legend className="text-sm">
            {f.label}
            {req ? <span className="text-[color:var(--p-error-text)]"> *</span> : null}
            {neededTag}
          </legend>
          <div className="mt-1 flex gap-4 text-sm">
            {[
              ["yes", "Yes"],
              ["no", "No"],
            ].map(([val, text]) => (
              <label key={val} className="flex items-center gap-1.5">
                <input type="radio" name={f.key} value={val} required={must} defaultChecked={(v === true && val === "yes") || (v === false && val === "no")} />
                {text}
              </label>
            ))}
          </div>
        </fieldset>,
      );
    case "birthday": {
      const b = v as { month: number; day: number; is_public: boolean } | null;
      return wrap(
        <fieldset>
          <legend className={labelCls}>{f.label}</legend>
          <div className="flex flex-wrap items-center gap-2">
            <select name="birthday_month" defaultValue={b ? String(b.month) : ""} className={`${inputCls} max-w-[11rem]`} aria-label="Birthday month">
              <option value="">Month</option>
              {MONTHS.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </select>
            <select name="birthday_day" defaultValue={b ? String(b.day) : ""} className={`${inputCls} max-w-[6rem]`} aria-label="Birthday day">
              <option value="">Day</option>
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" name="birthday_public" defaultChecked={!!b?.is_public} />
              Show to the whole team
            </label>
          </div>
          {hint}
        </fieldset>,
      );
    }
    case "money":
      return wrap(
        <label className="block">
          {label}
          <span className="relative block">
            <span aria-hidden="true" className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm ${muted}`}>$</span>
            <input
              name={f.key}
              type="text"
              inputMode="decimal"
              pattern="\$?[0-9,]*(\.[0-9]{0,2})?"
              title="A dollar amount, e.g. 150 or 150.50"
              placeholder="0.00"
              defaultValue={v === null || v === undefined ? "" : String(v)}
              required={must}
              className={`${inputCls} pl-7`}
            />
          </span>
          {hint}
        </label>,
      );
    default:
      return wrap(
        <label className="block">
          {label}
          <input
            name={f.key}
            type={f.type === "number" ? "number" : f.type}
            defaultValue={v === null || v === undefined ? "" : String(v)}
            maxLength={f.max}
            required={must}
            className={inputCls}
          />
          {hint}
        </label>,
      );
  }
}

export function LockIcon() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" className="mt-0.5 inline-block shrink-0">
      <path
        d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2h.5A1 1 0 0 1 13 8v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h.5Zm1.5 0h4V5a2 2 0 0 0-4 0v2Z"
        fill="currentColor"
      />
    </svg>
  );
}
