"use client";
import ActionForm from "../_components/ActionForm";
import { Field, inputCls } from "../_components/ui";
import { createFunder } from "./actions";
import { FUNDER_KINDS } from "@/lib/funding";

export default function NewFunderForm() {
  return (
    <ActionForm action={createFunder} submitLabel="Add funder" className="grid gap-3 sm:grid-cols-3">
      <Field label="Name"><input name="name" className={inputCls} required maxLength={200} /></Field>
      <Field label="Type">
        <select name="kind" className={inputCls} defaultValue="company">
          {FUNDER_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
        </select>
      </Field>
      <Field label="Website"><input name="website" className={inputCls} placeholder="https://…" /></Field>
    </ActionForm>
  );
}
