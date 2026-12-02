"use client";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { btnCta, errorBox, inputBase, labelCls, muted } from "@/app/portal/calendar/styles";
import { saveTeamStat, type StatFormState } from "../actions";
import type { TeamStatKey } from "@/lib/team-stats";

export default function StatForm({
  statKey, live, override, showPublic, publicLabel,
}: { statKey: TeamStatKey; live: number; override: number | null; showPublic: boolean; publicLabel: string }) {
  const [state, submit, pending] = useKeptActionState<StatFormState, FormData>(saveTeamStat, {});
  return (
    <form onSubmit={submit} className="mt-4 border-t border-[color:var(--p-border)] pt-4">
      <input type="hidden" name="key" value={statKey} />
      <label className={labelCls} htmlFor={`override-${statKey}`}>Override</label>
      <input
        id={`override-${statKey}`}
        name="override"
        type="number"
        min={0}
        max={9999}
        step={1}
        inputMode="numeric"
        defaultValue={override ?? ""}
        placeholder={`Blank = live (${live})`}
        className={`portal-surface w-full ${inputBase}`}
      />
      <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm text-[color:var(--p-text)]">
        <input type="checkbox" name="show_public" defaultChecked={showPublic} className="h-4 w-4 accent-[color:var(--p-accent)]" />
        Show on the public website as &ldquo;{publicLabel}&rdquo;
      </label>
      {state.error && <p className={`${errorBox} mt-3`} role="alert">{state.error}</p>}
      <div className="mt-3 flex items-center gap-3">
        <button type="submit" className={btnCta} disabled={pending}>{pending ? "Saving…" : "Save"}</button>
        {state.ok && !pending && <span className={`text-sm ${muted}`} role="status">Saved</span>}
      </div>
    </form>
  );
}
