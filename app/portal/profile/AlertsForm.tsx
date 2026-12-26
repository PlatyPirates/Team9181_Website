"use client";

import { useKeptActionState } from "@/lib/use-kept-action-state";
import { saveJoinAlerts, type PrefsState } from "@/app/portal/recruiting/actions";
import { ALERT_KINDS, ALERT_LABEL } from "@/lib/recruiting";

const btnCta =
  "rounded border-2 border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] px-4 py-2 font-bold text-[color:var(--p-cta-text)] hover:bg-[color:var(--p-cta-hover-bg)] disabled:opacity-60";

/** Leads: Join Us forms and new portal accounts. The same switches are in Settings → My Notifications. */
export default function AlertsForm({ prefs }: { prefs: { email: boolean; push: boolean; kinds: string[] } }) {
  const [state, action, pending] = useKeptActionState<PrefsState, FormData>(saveJoinAlerts, {});
  return (
    <form key={JSON.stringify(prefs)} onSubmit={action} className="portal-surface space-y-5 rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-6 text-[color:var(--p-text)]">
      <fieldset>
        <legend className="font-semibold">Join Us forms and new accounts: alert me about</legend>
        <div className="mt-2 flex flex-wrap gap-4">
          {ALERT_KINDS.map((k) => (
            <label key={k} className="flex items-center gap-2">
              <input type="checkbox" name={`kind_${k}`} defaultChecked={prefs.kinds.includes(k)} />
              {ALERT_LABEL[k]}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-4">
        <label className="flex items-center gap-2"><input type="checkbox" name="join_email" defaultChecked={prefs.email} /> By email</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="join_push" defaultChecked={prefs.push} /> On my phone, once it&apos;s set up above</label>
      </div>
      {state.error && <p className="text-sm text-[color:var(--p-error-text)]" role="alert">{state.error}</p>}
      <div className="flex items-center gap-3">
        <button className={btnCta} disabled={pending}>{pending ? "Saving…" : "Save"}</button>
        {state.ok && !pending && <span className="text-sm font-semibold" role="status">{state.ok}</span>}
      </div>
    </form>
  );
}
