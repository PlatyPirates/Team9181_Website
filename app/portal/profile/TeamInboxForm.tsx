"use client";

import { useKeptActionState } from "@/lib/use-kept-action-state";
import { saveTeamEmailPrefs, type PrefsState } from "@/app/portal/recruiting/actions";
import { TEAM_EMAIL_KINDS, TEAM_EMAIL_LABEL } from "@/lib/recruiting";

const btnCta =
  "rounded border-2 border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] px-4 py-2 font-bold text-[color:var(--p-cta-text)] hover:bg-[color:var(--p-cta-hover-bg)] disabled:opacity-60";

/** Team-wide switch for which alert emails go to the shared team inbox. */
export default function TeamInboxForm({ kinds, address, ready }: { kinds: string[]; address: string; ready: boolean }) {
  const [state, action, pending] = useKeptActionState<PrefsState, FormData>(saveTeamEmailPrefs, {});
  return (
    <form onSubmit={action} className="portal-surface max-w-2xl space-y-4 rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-6 text-[color:var(--p-text)]">
      <div>
        <h3 className="font-semibold">Team inbox emails</h3>
        <p className="mt-1 text-sm text-[color:var(--p-text-muted)]">
          Also email {address ? <b>{address}</b> : "the team address"} about these. This setting is shared by all Leads.
        </p>
      </div>
      <div className="flex flex-wrap gap-4">
        {TEAM_EMAIL_KINDS.map((k) => (
          <label key={k} className="flex items-center gap-2">
            <input type="checkbox" name={`team_${k}`} defaultChecked={kinds.includes(k)} />
            {TEAM_EMAIL_LABEL[k]}
          </label>
        ))}
      </div>
      {!ready && (
        <p className="text-sm text-[color:var(--p-text-muted)]">Run migration 0020_team_alert_settings.sql in Supabase to turn this on.</p>
      )}
      {state.error && <p className="text-sm text-[color:var(--p-error-text)]" role="alert">{state.error}</p>}
      {state.ok && <p className="text-sm" role="status">{state.ok}</p>}
      <button className={btnCta} disabled={pending}>{pending ? "Saving…" : "Save team inbox"}</button>
    </form>
  );
}
