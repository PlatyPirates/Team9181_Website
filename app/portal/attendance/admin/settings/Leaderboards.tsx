"use client";
import { useOptimistic, useState, useTransition } from "react";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import type { Season } from "@/lib/attendance";
import { datesLabel, repeatLabel, roundOf, weekStart, type Board } from "@/lib/attendance-boards";
import { addLeaderboard, deleteBoard, deleteSeason, setOnHome, type ActionState } from "../../actions";
import { Field, btnSmall, inputCls, muted, panel, sectionTitle } from "../../_components/kit";

const TYPES = [
  { key: "season", label: "Season", hint: "Also sets the season in My hours, People, Metrics and the dashboards." },
  { key: "dates", label: "Start to end dates", hint: "Counts between two dates. The season stays as it is." },
  { key: "week", label: "Repeats every week", hint: "Starts over each week on the same weekday." },
  { key: "month", label: "Repeats every month", hint: "Starts over each month on the same day." },
  { key: "custom", label: "Repeats, custom", hint: "Starts over as often as you choose." },
] as const;
type Type = (typeof TYPES)[number]["key"];

/** Two side by side, or stacked when the card is too narrow for both. */
const pair = "grid gap-2 grid-cols-[repeat(auto-fit,minmax(min(100%,8.25rem),1fr))]";

export default function Leaderboards({ seasons, boards, homeSeason, today }: { seasons: Season[]; boards: Board[]; homeSeason: boolean; today: string }) {
  const [name, setName] = useState("");
  const [type, setType] = useState<Type>("season");
  const [picked, setPicked] = useState<string | null>(null);
  const [ends, setEnds] = useState("");
  const [every, setEvery] = useState("2");
  const [unit, setUnit] = useState<"day" | "week" | "month">("week");
  const [state, submit, pending] = useKeptActionState<ActionState>(async (prev, fd) => {
    const r = await addLeaderboard(prev, fd);
    if (r.ok) { setName(""); setPicked(null); setEnds(""); }
    return r;
  }, {});
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<ActionState>({});
  const [home, setHome] = useOptimistic([...(homeSeason ? ["season"] : []), ...boards.filter((b) => b.on_home).map((b) => b.id)]);
  const tick = (id: string, on: boolean) => start(async () => {
    setHome(on ? [...home, id] : home.filter((x) => x !== id));
    setMsg(await setOnHome(id, on));
  });

  // Until someone picks a date, repeating ones start with the current week or month.
  const starts = picked ?? (type === "month" ? `${today.slice(0, 8)}01` : type === "week" || type === "custom" ? weekStart(today) : "");
  const repeats = type === "week" || type === "month" || type === "custom";
  const n = type === "custom" ? Number(every) : 1;
  const schedule = repeats && starts && Number.isInteger(n) && n >= 1 && n <= 365
    ? { starts_on: starts, ends_on: ends || null, every: n, unit: type === "custom" ? unit : type } : null;
  const now = schedule && roundOf(schedule, today);

  const remove = (what: string, run: () => Promise<ActionState>) => {
    if (window.confirm(`Delete ${what}? Hours are not deleted.`)) start(async () => { setMsg({ error: (await run()).error }); });
  };
  const line = (key: string, title: string, detail: string, run: () => Promise<ActionState>) => (
    <li key={key} className="flex items-baseline justify-between gap-3 text-[color:var(--p-text)]">
      <span className="min-w-0 wrap-anywhere"><b>{title}</b> <span className={muted}>{detail}</span></span>
      <button type="button" disabled={busy} onClick={() => remove(title, run)} aria-label={`Delete ${title}`} className={`shrink-0 text-xs underline ${muted}`}>Delete</button>
    </li>
  );

  return (
    <section className={panel}>
      <h2 className={sectionTitle}>Leaderboards</h2>
      <p className={`mt-1 text-sm ${muted}`}>Everyone picks between these on the Hours tab. Week and Month are always there. Old seasons and earlier rounds stay viewable.</p>
      <ul className="mt-3 space-y-1.5 text-sm">
        {seasons.map((x) => line(x.id, x.name, `season, ${datesLabel(x.starts_on, x.ends_on, today)}`, () => deleteSeason(x.id)))}
        {boards.map((b) => {
          const r = roundOf(b, today);
          const span = datesLabel(r.from, r.to, today);
          const over = b.ends_on !== null && b.ends_on < today;
          return line(b.id, b.name, b.every ? `${repeatLabel(b)}, ${over ? "ended, last" : r.from > today ? "first" : "now"} ${span}` : span, () => deleteBoard(b.id));
        })}
      </ul>

      <fieldset className="mt-4">
        <legend className="font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">Show on the Attendance home</legend>
        <div className="mt-1.5 space-y-1.5 text-sm">
          {[{ id: "season", name: "The current season" }, ...boards].map((b) => (
            <label key={b.id} className="flex items-start gap-2 text-[color:var(--p-text)]">
              <input type="checkbox" checked={home.includes(b.id)} disabled={busy} onChange={(e) => tick(b.id, e.target.checked)}
                className="mt-0.5 size-4 shrink-0 accent-[color:var(--p-cta-bg)]" />
              <span className="min-w-0 wrap-anywhere">{b.name}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <p role="status" className="text-sm">
        {msg.error ? <span className="text-[color:var(--p-error-text)]">{msg.error}</span> : msg.ok && !busy ? <span className="text-[color:var(--p-text)]">✓ Saved</span> : null}
      </p>

      <form onSubmit={submit} className="mt-4 space-y-3 border-t border-[color:var(--p-border)] pt-4">
        <Field label="Add a leaderboard" hint={TYPES.find((t) => t.key === type)!.hint}>
          <select name="type" value={type} onChange={(e) => setType(e.target.value as Type)} className={inputCls}>
            {TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
        </Field>
        <Field label="Name">
          <input name="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} className={inputCls}
            placeholder={{ season: "2027 season", dates: "Build season", week: "Weekly race", month: "Monthly race", custom: "Sprint" }[type]} />
        </Field>
        {type === "custom" && (
          <div className={pair}>
            <Field label="Repeats every"><input type="number" name="every" min={1} max={365} required value={every} onChange={(e) => setEvery(e.target.value)} className={inputCls} /></Field>
            <Field label="Unit">
              <select name="unit" value={unit} onChange={(e) => setUnit(e.target.value as typeof unit)} className={inputCls}>
                <option value="day">Days</option><option value="week">Weeks</option><option value="month">Months</option>
              </select>
            </Field>
          </div>
        )}
        <div className={pair}>
          <Field label={repeats ? "First starts" : "Starts"}>
            <input type="date" name="starts_on" required value={starts} onChange={(e) => setPicked(e.target.value)} className={inputCls} />
          </Field>
          <Field label={type === "dates" ? "Ends" : repeats ? "Stops (optional)" : "Ends (optional)"}>
            <input type="date" name="ends_on" required={type === "dates"} min={starts || undefined} value={ends} onChange={(e) => setEnds(e.target.value)} className={inputCls} />
          </Field>
        </div>
        {now && <p className={`text-xs ${muted}`}>{now.from > today ? "First" : "Current"} round: {datesLabel(now.from, now.to, today)}.</p>}
        <button type="submit" disabled={pending} className={btnSmall}>{pending ? "Adding…" : "Add"}</button>
      </form>
      {state.error && <p className="mt-2 text-sm text-[color:var(--p-error-text)]">{state.error}</p>}
      {state.ok && !pending && <p role="status" className="mt-2 text-sm text-[color:var(--p-text)]">✓ {state.message}</p>}
    </section>
  );
}
