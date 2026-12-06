"use client";
import ActionForm from "@/app/portal/sponsors/_components/ActionForm";
import { createModule } from "../actions";
import { Field, inputCls } from "../_components/ui";

export default function NewModuleForm({ areas }: { areas: { value: string; label: string }[] }) {
  return (
    <ActionForm action={createModule} submitLabel="Create and start writing" className="grid gap-3 sm:grid-cols-[1fr_220px]">
      <Field label="Title"><input name="title" required maxLength={140} placeholder="e.g. Intro to Command-Based Java" className={inputCls} /></Field>
      <Field label="Area">
        <select name="area" required className={inputCls} defaultValue={areas.length === 1 ? areas[0]!.value : ""}>
          <option value="" disabled>Pick one</option>
          {areas.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
        </select>
      </Field>
    </ActionForm>
  );
}
