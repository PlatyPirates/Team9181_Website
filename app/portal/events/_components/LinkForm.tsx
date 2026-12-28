"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { linkCalendarEvent, type ActionState } from "../actions";
import type { EvtType } from "@/lib/events";
import { SavedNote } from "./forms";
import { Field, btnCta, inputCls } from "./ui";

export function LinkForm({ calId, occ, types }: { calId: string; occ: string; types: EvtType[] }) {
  const [state, submit, pending] = useKeptActionState<ActionState>(linkCalendarEvent, {});
  const router = useRouter();
  useEffect(() => { if (state.ok && state.id) router.push(`/portal/events/${state.id}/edit`); }, [state, router]);
  return (
    <form onSubmit={submit} className="space-y-3">
      <input type="hidden" name="calendar_event_id" value={calId} />
      <input type="hidden" name="occurrence" value={occ} />
      <Field label="What kind of team event is it?">
        <select name="type" required className={`${inputCls} sm:max-w-xs`}>
          {types.filter((t) => !t.archived).map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
        </select>
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending} className={btnCta}>{pending ? "Adding…" : "Make it a team event"}</button>
        <SavedNote state={state} />
      </div>
    </form>
  );
}
