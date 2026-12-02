"use client";
import { useState } from "react";
import ActionForm from "../../_components/ActionForm";
import { Field, inputCls } from "../../_components/ui";
import { createItem } from "../../actions";
import { FUNDER_KINDS, KINDS, PRIORITIES } from "@/lib/funding";

export default function NewItemForm({
  funders, seasons, currentSeason, defaultSeason, statuses, amounts, canDecide, defaultFunder,
}: {
  funders: { id: string; name: string }[];
  seasons: { value: string; label: string }[];
  currentSeason: string;
  defaultSeason: string;
  statuses: { key: string; label: string; grp: string }[];
  amounts: boolean;
  canDecide: boolean;
  defaultFunder: string;
}) {
  const [funder, setFunder] = useState(defaultFunder || (funders.length ? "" : "new"));
  const [season, setSeason] = useState(defaultSeason);
  const past = season < currentSeason;
  const [status, setStatus] = useState(past && canDecide ? "awarded" : "prospect");
  const grp = statuses.find((s) => s.key === status)?.grp;
  const pickSeason = (v: string) => {
    setSeason(v);
    // Past records usually already have an outcome; current ones start as a prospect.
    const nowPast = v < currentSeason;
    if (nowPast !== past) setStatus(nowPast && canDecide ? "awarded" : "prospect");
  };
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
      <Field label="Season" hint={past ? "A past season. Good for backfilling sponsors, grants, files and answers from earlier years." : undefined}>
        <select name="season" className={inputCls} value={season} onChange={(e) => pickSeason(e.target.value)}>
          {seasons.map((s) => <option key={s.value} value={s.value}>{s.label}{s.value === currentSeason ? " (this season)" : ""}</option>)}
        </select>
      </Field>
      {statuses.length > 0 && (
        <Field label={past ? "How it ended" : "Status"}>
          <select name="status" className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)}>
            {statuses.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        </Field>
      )}
      {amounts && canDecide && grp === "won" && (
        <Field label="Amount awarded" hint="Optional, in dollars. Leave blank for in-kind; add details on the record's After tab.">
          <input name="amount_awarded" inputMode="decimal" className={inputCls} placeholder="$2,500" />
        </Field>
      )}
      <Field label="Priority">
        <select name="priority" className={inputCls} defaultValue="medium">
          {PRIORITIES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
      </Field>
      <Field label={past ? "Applied or due on" : "Application due"} hint="Optional. Add more dates on the record.">
        <input type="date" name="due_on" className={inputCls} />
      </Field>
      {amounts && (
        <Field label={past ? "We asked for" : "We're asking for"} hint="Optional, in dollars.">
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
