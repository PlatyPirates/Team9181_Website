"use client";
// One quick poll: voting while it's open, the results after. Used by the widget, the window behind the "vote" bar, and the past polls.
import { useState } from "react";
import { errMsg, rpc } from "@/lib/dashboard-client";
import { POLLS_CHANGED, whenText, type PollData } from "@/lib/dashboard";

const dim = "text-[color:var(--p-text-muted)]";
const solid = "rounded-lg bg-[color:var(--p-cta-bg)] px-[0.9em] py-[0.45em] font-bold text-[color:var(--p-cta-text)] hover:bg-[color:var(--p-cta-hover-bg)] disabled:opacity-50";

/** `reload` gets the poll again after a change. `note` goes in the small line at the bottom. */
export default function PollCard({ p, now, tv = false, reload, onDelete, note }: { p: PollData; now: number; tv?: boolean; reload?: () => Promise<void>; onDelete?: () => void; note?: string }) {
  const [mine, setMine] = useState<number[] | null>(null), [busy, setBusy] = useState(false), [names, setNames] = useState(false), [err, setErr] = useState("");
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true); setErr("");
    try { await f(); await reload?.(); setMine(null); window.dispatchEvent(new Event(POLLS_CHANGED)); } catch (e) { setErr(errMsg(e)); }
    setBusy(false);
  };
  const vote = (picks: number[]) => run(() => rpc("dash_vote", { p_poll: p.id, p_picks: picks }));
  const out = p.asked === false, over = p.over || (!!p.closes && Date.parse(p.closes) <= now), picks = mine ?? p.mine ?? [], most = Math.max(1, ...(p.n ?? []));
  const tap = (i: number) => {
    if (p.multi) setMine(picks.includes(i) ? picks.filter((x) => x !== i) : [...picks, i]);
    else vote(picks.includes(i) ? [] : [i]);
  };
  return (
    <section aria-label={p.q}>
      <b className="block text-[1.1em] leading-snug [overflow-wrap:anywhere]">{p.q}</b>
      {p.for && <span className={`block text-[0.88em] ${dim} [overflow-wrap:anywhere]`}>🔒 Only for {p.for}{out && !over ? ". You're not in it, so you can't vote." : ""}</span>}
      <ul className="m-0! mt-[0.4em] grid gap-[0.35em]">{p.o.map((o, n) => {
        const i = n + 1, on = picks.includes(i), c = p.n?.[n], share = c && p.people ? Math.round((c / p.people) * 100) : 0;
        const inner = (
          <>
            {p.n && <span aria-hidden className="absolute inset-y-0 left-0 bg-[#7c3aed] opacity-25 transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${((c ?? 0) / most) * 100}%` }} />}
            <span className="relative flex items-baseline gap-[0.5em]"><span aria-hidden className={`font-bold ${on ? "" : "opacity-0"}`}>✓</span><span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{o}</span>{p.n && <span className="shrink-0 tabular-nums"><b>{c}</b> <span className={dim}>{share}%</span></span>}</span>
          </>
        );
        const cls = `relative block w-full overflow-hidden rounded-[0.5em] border px-[0.6em] py-[0.45em] text-left ${on ? "border-2 border-[#7c3aed] font-semibold" : "border-[color:var(--p-border-strong)]"}`;
        return <li key={n}>{tv || over || out ? <div className={cls}>{inner}</div> : <button type="button" aria-pressed={on} disabled={busy} onClick={() => tap(i)} className={`${cls} hover:border-[#7c3aed]`}>{inner}</button>}
          {names && !!p.who?.[n]?.length && <span className={`block px-[0.6em] text-[0.88em] ${dim}`}>{p.who[n].join(", ")}</span>}</li>;
      })}</ul>
      {p.multi && mine && !over && <button type="button" disabled={busy} className={`${solid} mt-[0.4em]`} onClick={() => vote(picks)}>Vote</button>}
      {err && <p role="alert" className="m-0! mt-[0.35em] text-[color:var(--p-error-text)]">{err}</p>}
      <div className={`mt-[0.35em] flex flex-wrap items-center gap-x-[0.8em] gap-y-[0.2em] text-[0.88em] ${dim}`}>
        <span>{p.people} {p.people === 1 ? "person" : "people"} voted{note ? ` · ${note}` : over ? " · Closed" : p.closes ? ` · Closes ${whenText(p.closes, false, now)}` : ""}{!p.n && !over && !out ? " · Vote to see the results" : p.multi && !over && !out ? " · Pick as many as you like" : ""}</span>
        {p.named && p.who && <button type="button" className="underline" aria-expanded={names} onClick={() => setNames(!names)}>{names ? "Hide names" : "Who picked what"}</button>}
        {p.named && !p.who && !tv && <span>Names are shown with the answers</span>}
        {p.run && <button type="button" className="underline" disabled={busy} onClick={() => run(() => rpc("dash_poll_set", { p_poll: p.id, p_do: over ? "open" : "close" }))}>{over ? "Open again" : "Close"}</button>}
        {p.del && onDelete && <button type="button" className="underline" onClick={onDelete}>Delete</button>}
      </div>
    </section>
  );
}
