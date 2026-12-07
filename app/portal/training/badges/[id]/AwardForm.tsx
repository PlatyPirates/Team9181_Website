"use client";
import ActionForm from "@/app/portal/sponsors/_components/ActionForm";
import { awardBadge } from "../../actions";
import { Field, inputCls } from "../../_components/ui";

export default function AwardForm({ badgeId, people }: { badgeId: string; people: { id: string; name: string }[] }) {
  return (
    <ActionForm action={awardBadge} submitLabel="Award" resetOnSave className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="badge" value={badgeId} />
      <Field label="Person">
        <select name="member" required defaultValue="" className={inputCls}>
          <option value="" disabled>Pick someone</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </Field>
      <Field label="Note (optional)"><input name="note" maxLength={300} placeholder="e.g. Trained in person, fall 2026" className={inputCls} /></Field>
    </ActionForm>
  );
}
