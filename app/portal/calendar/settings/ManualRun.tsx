"use client";
import { useActionState } from "react";
import { runBackgroundNow, type ManualRunState } from "../actions";
import { btnGhost, errorBox, hintBox, muted } from "../styles";

/** Lead-only "Run it now" for the background job, with a cost warning and confirmation. */
export default function ManualRun({ lastManual }: { lastManual: string | null }) {
  const [state, run, pending] = useActionState<ManualRunState, FormData>(runBackgroundNow, {});
  return (
    <form action={run} className="mt-6 grid gap-3 border-t border-[color:var(--p-border)] pt-4 text-sm">
      <span className="font-semibold text-[color:var(--p-text)]">Run it now</span>
      <p className={`${hintBox} text-sm`}>
        <b>Heads up:</b> a manual run does everything a scheduled run does: sends any reminders that are coming due, pushes
        pending changes to every connected Google calendar, and runs Training and Attendance jobs. It can take up to a minute
        and uses the website&apos;s monthly server time, more when many calendars need updating. Use it when something must go
        out right away (for example, after fixing an event people are about to get reminded about), not as a habit.
        Leads can start it at most once every 5 minutes.
      </p>
      <label className="flex items-start gap-2">
        <input type="checkbox" name="understand" required className="mt-0.5" />
        <span>I understand this uses server time and sends any reminders that are due now.</span>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button className={btnGhost} disabled={pending}>{pending ? "Running… (up to a minute)" : "Run background job now"}</button>
        {lastManual && <span className={`text-xs ${muted}`}>Last manual run {lastManual}.</span>}
      </div>
      {state.error && <p className={errorBox} role="alert">{state.error}</p>}
      {state.summary && <p className={state.ok ? hintBox : muted} role="status">{state.summary}</p>}
    </form>
  );
}
