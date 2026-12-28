"use client";
import { useState, useTransition } from "react";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { toLocalInput } from "@/lib/attendance";
import { cancelFix, decideFix, reviewHours, type ActionState } from "../actions";
import { btnCta, btnGhost, inputCls, muted } from "../_components/kit";

export function Decide({ id, seen, start, end, times = true }: { id: string; /** updated_at as shown here, so a later change isn't approved unseen. */ seen?: string; start: string | null; end: string | null; times?: boolean }) {
  const [state, submit, pending] = useKeptActionState<ActionState>(decideFix, {});
  const [edit, setEdit] = useState(false);
  if (state.ok) return <p className="text-sm font-semibold text-[color:var(--p-text)]">{state.message}</p>;
  return (
    <form onSubmit={submit} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="seen" value={seen ?? ""} />
      {edit && (
        <div className="grid gap-2 sm:grid-cols-2">
          {start && <label className={`text-xs ${muted}`}>In<input type="datetime-local" name="start" defaultValue={toLocalInput(start)} className={inputCls} /></label>}
          {end && <label className={`text-xs ${muted}`}>Out<input type="datetime-local" name="end" defaultValue={toLocalInput(end)} className={inputCls} /></label>}
        </div>
      )}
      <input name="note" placeholder="Note (needed to decline)" maxLength={300} className={inputCls} />
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" name="decision" value="approve" disabled={pending} className={btnCta}>{edit ? "Approve with these times" : "Approve"}</button>
        <button type="submit" name="decision" value="decline" disabled={pending} className={btnGhost}>Decline</button>
        {!edit && times && <button type="button" onClick={() => setEdit(true)} className={`text-xs underline ${muted}`}>Change the times</button>}
      </div>
      {state.error && <p className="text-sm text-[color:var(--p-error-text)]">{state.error}</p>}
    </form>
  );
}

export function CancelFix({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span>
      <button type="button" disabled={pending} onClick={() => start(async () => { const r = await cancelFix(id); setMsg(r.error ?? null); })}
        className={`text-xs underline ${muted}`}>Cancel request</button>
      {msg && <span className="ml-2 text-xs text-[color:var(--p-error-text)]">{msg}</span>}
    </span>
  );
}

export function ReviewHours({ id, seen }: { id: string; seen?: string }) {
  const [state, submit, pending] = useKeptActionState<ActionState>(reviewHours, {});
  if (state.ok) return <p className="text-sm font-semibold text-[color:var(--p-text)]">{state.message}</p>;
  return (
    <form onSubmit={submit} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="seen" value={seen ?? ""} />
      <input name="note" placeholder="Note (needed to decline)" maxLength={300} className={inputCls} />
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" name="decision" value="approve" disabled={pending} className={btnCta}>Approve hours</button>
        <button type="submit" name="decision" value="decline" disabled={pending} className={btnGhost}>Decline</button>
      </div>
      {state.error && <p className="text-sm text-[color:var(--p-error-text)]">{state.error}</p>}
    </form>
  );
}
