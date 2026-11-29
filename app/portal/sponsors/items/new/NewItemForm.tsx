"use client";
import { useState } from "react";
import ActionForm from "../../_components/ActionForm";
import { Field, inputCls } from "../../_components/ui";
import { createItem } from "../../actions";
import { FUNDER_KINDS, KINDS, PRIORITIES } from "@/lib/funding";

export default function NewItemForm({
  funders, seasons, statuses, amounts, defaultFunder,
}: {
  funders: { id: string; name: string }[];
  seasons: { value: string; label: string }[];
  statuses: { key: string; label: string }[];
  amounts: boolean;
  defaultFunder: string;
}) {
  const [funder, setFunder] = useState(defaultFunder || (funders.length ? "" : "new"));
  return (
    <ActionForm action={createItem} submitLabel={statuses.length ? "Create" : "Send suggestion"} className="grid gap-4 sm:grid-cols-2">
      <Field label="Funder" hint="The organization. Pick one we've worked with, or add a new one.">
        <select name="funder_id" className={inputCls} value={funder} onChange={(e) => setFunder(e.target.value)} required>
          <option value="" disabled>Choose…</option>
          {funders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          <option value="new">+ New funder…</option>
        </select>
      </Field>
      {funder === "new" ? (
        <div className="grid gap-4 sm:col-span-1 sm:grid-cols-1">
          <Field label="New funder's name"><input name="new_funder" className={inputCls} required placeholder="Harbor Foundation" /></Field>
          <Field label="Funder type">
            <select name="funder_kind" className={inputCls} defaultValue="company">
              {FUNDER_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
            </select>
          </Field>
        </div>
      ) : <span className="hidden sm:block" />}
      <Field label="Title" hint="The funder's own name for the program, e.g. Community STEM Grant." wide>
        <input name="title" className={inputCls} required maxLength={200} />
      </Field>
      <Field label="Kind">
        <select name="kind" className={inputCls} defaultValue="grant">
          {KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
        </select>
      </Field>
      <Field label="Season">
        <select name="season" className={inputCls} defaultValue={seasons[0]?.value}>
          {seasons.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
      </Field>
      {statuses.length > 0 && (
        <Field label="Status">
          <select name="status" className={inputCls} defaultValue="prospect">
            {statuses.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        </Field>
      )}
      <Field label="Priority">
        <select name="priority" className={inputCls} defaultValue="medium">
          {PRIORITIES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
      </Field>
      <Field label="Application due" hint="Optional. Add more dates on the record.">
        <input type="date" name="due_on" className={inputCls} />
      </Field>
      {amounts && (
        <Field label="We're asking for" hint="Optional, in dollars.">
          <input name="amount_requested" inputMode="decimal" className={inputCls} placeholder="$5,000" />
        </Field>
      )}
      <Field label="Where to apply" wide>
        <input name="apply_url" className={inputCls} placeholder="https://…" />
      </Field>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" name="recurring" className="size-4 accent-[color:var(--p-cta-bg)]" />
        Comes back every season
      </label>
    </ActionForm>
  );
}
