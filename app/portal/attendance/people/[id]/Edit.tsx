"use client";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { toLocalInput, type SessionRow } from "@/lib/attendance";
import { addSession, editSession, type ActionState } from "../../actions";
import { Field, btnCta, btnGhost, inputCls, muted, panel, sectionTitle } from "../../_components/kit";

export function EditSession({ s }: { s: SessionRow }) {
  const [state, submit, pending] = useKeptActionState<ActionState>(editSession, {});
  return (
    <form onSubmit={submit} className={`${panel} space-y-3`}>
      <h2 className={sectionTitle}>Edit session</h2>
      <input type="hidden" name="id" value={s.id} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="In"><input type="datetime-local" name="start" required defaultValue={toLocalInput(s.started_at)} className={inputCls} /></Field>
        <Field label="Out" hint="Leave empty to keep it open."><input type="datetime-local" name="end" defaultValue={toLocalInput(s.ended_at)} className={inputCls} /></Field>
      </div>
      <label className="flex items-center gap-2 text-sm text-[color:var(--p-text)]">
        <input type="checkbox" name="excluded" defaultChecked={s.excluded} className="size-4 accent-[color:var(--p-cta-bg)]" /> Don&apos;t count these hours
      </label>
      <Field label="Reason" hint="Kept in the change log."><input name="reason" required minLength={2} defaultValue={s.exclude_reason ?? ""} className={inputCls} /></Field>
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className={btnCta}>Save</button>
        <button type="submit" name="delete" value="1" disabled={pending} className={btnGhost}
          onClick={(e) => { if (!window.confirm("Delete this session? It stays in the change log.")) e.preventDefault(); }}>Delete</button>
      </div>
      {state.error && <p className="text-sm text-[color:var(--p-error-text)]">{state.error}</p>}
      {state.ok && <p className="text-sm text-[color:var(--p-text)]">{state.message}</p>}
    </form>
  );
}

export function AddSession({ member }: { member: string }) {
  const [state, submit, pending] = useKeptActionState<ActionState>(addSession, {});
  return (
    <form onSubmit={submit} className={`${panel} space-y-3`}>
      <h2 className={sectionTitle}>Add a session</h2>
      <p className={`text-sm ${muted}`}>For hours that never got checked in.</p>
      <input type="hidden" name="member" value={member} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="In"><input type="datetime-local" name="start" required className={inputCls} /></Field>
        <Field label="Out"><input type="datetime-local" name="end" required className={inputCls} /></Field>
      </div>
      <Field label="Reason"><input name="reason" required minLength={2} className={inputCls} /></Field>
      <button type="submit" disabled={pending} className={btnCta}>Add</button>
      {state.error && <p className="text-sm text-[color:var(--p-error-text)]">{state.error}</p>}
      {state.ok && <p className="text-sm text-[color:var(--p-text)]">{state.message}</p>}
    </form>
  );
}
