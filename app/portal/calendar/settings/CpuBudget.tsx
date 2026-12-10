import { createClient } from "@/utils/supabase/server";
import { measureCpuNowForm, saveCpuBudgetForm } from "../actions";
import { btnGhost, card, hintBox, inputBase, labelCls, muted } from "../styles";

const min = (ms: number) => (ms / 60000).toFixed(1);

/** Lead-only card: today's measured server CPU, the daily cap and the warning level. */
export default async function CpuBudget() {
  const sb = await createClient();
  const [{ data: b }, { data: days }] = await Promise.all([
    sb.from("cpu_budget").select("cap_seconds, warn_pct, enabled, report_minutes").maybeSingle(),
    sb.from("cpu_usage_days").select("day, cpu_ms, warned_at, lean_at").order("day", { ascending: false }).limit(7),
  ]);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  const rows = (days ?? []) as { day: string; cpu_ms: number; warned_at: string | null; lean_at: string | null }[];
  const t = rows.find((r) => r.day === today);
  const capMs = (b?.cap_seconds ?? 270) * 1000;
  const used = Number(t?.cpu_ms ?? 0);
  const pct = Math.min(100, Math.round((used / capMs) * 100));
  return (
    <section id="budget" className={`${card} p-5 lg:col-span-2`}>
      <h2 className="font-display text-xl font-extrabold text-[color:var(--p-text)]">Daily CPU budget</h2>
      {!b ? (
        <p className={`mt-4 ${hintBox}`}>Run migration 0035_cpu_budget.sql in Supabase to turn this on.</p>
      ) : (
        <>
          <p className={`mt-2 max-w-3xl text-sm ${muted}`}>
            The website measures its own server time. At the cap it switches to low-power mode until midnight Central:
            scheduled background runs pause (the 11 PM run still happens), and Training autosave and time tracking pause.
            Browsing, signing in and saving keep working. Leads get an email at the warning level. This is an estimate:
            check it against Vercel&apos;s Usage page now and then.
          </p>
          <div className="mt-4">
            <div className="flex justify-between text-sm">
              <span><b>Today:</b> {min(used)} of {min(capMs)} min{b.enabled ? "" : " (cap switched off)"}</span>
              <span className={muted}>{t?.lean_at ? "Low-power mode is on" : `${pct}%`}</span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded bg-[color:var(--p-hint-bg)]" aria-hidden>
              <div className="h-full bg-[color:var(--p-accent)]" style={{ width: `${pct}%` }} />
            </div>
            {rows.length > 1 && (
              <p className={`mt-2 text-xs ${muted}`}>
                Last days: {rows.filter((r) => r.day !== today).map((r) => `${r.day.slice(5)} ${min(Number(r.cpu_ms))}`).join(" · ")} min
              </p>
            )}
          </div>
          <form action={saveCpuBudgetForm} className="mt-4 flex flex-wrap items-end gap-4 text-sm">
            <label className="grid gap-1">
              <span className={labelCls}>Daily cap (minutes)</span>
              <input name="cap_minutes" type="number" min={0.5} max={60} step={0.5} defaultValue={b.cap_seconds / 60} className={`${inputBase} w-28`} />
            </label>
            <label className="grid gap-1">
              <span className={labelCls}>Warn Leads at</span>
              <select name="warn_pct" defaultValue={b.warn_pct} className={inputBase}>
                {[50, 60, 75, 90].map((p) => <option key={p} value={p}>{p}%</option>)}
              </select>
            </label>
            <label className="grid gap-1">
              <span className={labelCls}>Measure every</span>
              <select name="report_minutes" defaultValue={b.report_minutes ?? 360} className={inputBase}>
                {[[15, "15 minutes"], [60, "hour"], [180, "3 hours"], [360, "6 hours (default)"], [720, "12 hours"], [1440, "24 hours"]].map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2 pb-2">
              <input type="checkbox" name="enabled" defaultChecked={b.enabled} /> Enforce the cap
            </label>
            <button className={btnGhost}>Save budget</button>
          </form>
          <p className={`mt-3 text-xs ${muted}`}>
            Each server copy reports its usage on this schedule and when it shuts down. Longer gaps mean fewer database writes,
            but today&apos;s number lags behind, and the cap can kick in late. Usage from a copy that stops without reporting is missed,
            so the real number can be a bit higher.
          </p>
          <form action={measureCpuNowForm} className="mt-2">
            <button className={btnGhost}>Measure now</button>
            <span className={`ml-3 text-xs ${muted}`}>Reports the server copy that answers this click right away (others report on schedule).</span>
          </form>
        </>
      )}
    </section>
  );
}
