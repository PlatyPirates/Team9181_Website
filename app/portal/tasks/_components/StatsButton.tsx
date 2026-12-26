"use client";
import { Choice, Pop } from "./fields";
import { STATS, useTasks } from "./shell";

/** Phones: what's shown under each task's name. Kept on this device. */
export function StatsButton() {
  const { off, setOff } = useTasks();
  const all = !off.length;
  return (
    <span className="flex md:hidden">
      <Pop label={`Stats: ${all ? "all shown" : off.length === STATS.length ? "hidden" : "some hidden"}. Change`} title="Show on every task" trigger={
        <span className={`inline-flex h-[1.95rem] items-center rounded border px-2.5 text-xs font-semibold ${all ? "border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "portal-surface border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] text-[color:var(--p-text)]"}`}>Stats</span>}>
        {() => (
          <>
            {STATS.map((s) => <Choice key={s.key} on={!off.includes(s.key)} onClick={() => setOff(off.includes(s.key) ? off.filter((x) => x !== s.key) : [...off, s.key])}>{s.label}</Choice>)}
            <button type="button" onClick={() => setOff(all ? STATS.map((s) => s.key) : [])} className="mt-1 min-h-12 w-full rounded-lg border border-[color:var(--t-band-line)] font-semibold text-[color:var(--p-accent)]">{all ? "Hide all" : "Show all"}</button>
          </>
        )}
      </Pop>
    </span>
  );
}
