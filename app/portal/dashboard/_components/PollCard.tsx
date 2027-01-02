"use client";
// One quick poll: voting while it's open, the results after. Used by the widget, the window behind the "vote" bar, and the past polls.
import { useState } from "react";
import { errMsg, rpc } from "@/lib/dashboard-client";
import { usePics } from "@/lib/poll-pics";
import { POLLS_CHANGED, dayParts, dayWords, pollLook, whenText, type PollData, type PollLook } from "@/lib/dashboard";
import { EditedTag, type PollWindow } from "./PollEdit";

const dim = "text-[color:var(--p-text-muted)]";
const solid = "rounded-lg bg-[color:var(--p-cta-bg)] px-[0.9em] py-[0.45em] font-bold text-[color:var(--p-cta-text)] hover:bg-[color:var(--p-cta-hover-bg)] disabled:opacity-50";

/** A page off a wall calendar. */
function Leaf({ d, className = "" }: { d: string; className?: string }) {
  const p = dayParts(d);
  return <span aria-hidden className={`block w-[2.9em] overflow-hidden rounded-[0.3em] border border-[color:var(--p-border-strong)] bg-white text-center font-semibold leading-none text-[#1f2937] ${className}`}><span className="block bg-[#6b1e2a] py-[0.2em] text-[0.7em] uppercase text-white">{p.month}</span><span className="block py-[0.2em] text-[1.35em]">{p.day}</span></span>;
}

/** `as` lays it out another way than the poll itself says. `tv`: nothing can be pressed; a paired TV has its token here. `onWindow` opens the edit form or the history. `reload` gets the poll again after a change. `note` goes in the small line at the bottom. */
export default function PollCard({ p, now, tv = false, as, reload, onDelete, onWindow, note }: { p: PollData; now: number; tv?: string | boolean; as?: PollLook | null; reload?: () => Promise<void>; onDelete?: () => void; onWindow?: (w: PollWindow) => void; note?: string }) {
  const [mine, setMine] = useState<number[] | null>(null), [busy, setBusy] = useState(false), [names, setNames] = useState(false), [err, setErr] = useState(""), [rev, setRev] = useState(p.rev);
  // Changed while they were choosing: what they ticked may be another answer now.
  if (rev !== p.rev) { setRev(p.rev); setMine(null); }
  const look = as ?? pollLook(p), urls = usePics((p.x ?? []).map((x) => x.img), typeof tv === "string" ? tv : null);
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true); setErr("");
    try { await f(); await reload?.(); setMine(null); window.dispatchEvent(new Event(POLLS_CHANGED)); } catch (e) { setErr(errMsg(e)); setMine(null); await reload?.().catch(() => {}); }
    setBusy(false);
  };
  const vote = (picks: number[]) => run(() => rpc("dash_vote", { p_poll: p.id, p_picks: picks, p_rev: p.rev }));
  const out = p.asked === false, over = p.over || (!!p.closes && Date.parse(p.closes) <= now), picks = mine ?? p.mine ?? [], most = Math.max(1, ...(p.n ?? []));
  const tap = (i: number) => {
    if (p.multi) setMine(picks.includes(i) ? picks.filter((x) => x !== i) : [...picks, i]);
    else vote(picks.includes(i) ? [] : [i]);
  };
  return (
    <section aria-label={p.q}>
      <b className="block text-[1.1em] leading-snug [overflow-wrap:anywhere]">{p.q}</b>
      {p.edited && <EditedTag p={p} tv={!!tv} />}
      {p.for && <span className={`block text-[0.88em] ${dim} [overflow-wrap:anywhere]`}>🔒 Only for {p.for}{out && !over ? ". You're not in it, so you can't vote." : ""}</span>}
      {!!p.lost?.length && <p className="m-0! mt-[0.5em]! rounded-[0.5em] border border-[#b45309] px-[0.6em] py-[0.4em] text-[0.92em] [overflow-wrap:anywhere]">Your vote was for {p.lost.map((t) => `"${t}"`).join(" and ")}, which was taken off this poll.{!over && !out && !p.mine ? " Please pick again." : ""}</p>}
      <ul className={`m-0! mt-[0.5em]! ${{ list: "grid gap-[0.35em]", tiles: "grid grid-cols-[repeat(auto-fill,minmax(min(8.5em,45%),1fr))] gap-[0.5em]", big: "grid gap-[0.7em]", chips: "flex flex-wrap gap-[0.4em]" }[look]}`}>{p.o.map((o, n) => {
        const i = n + 1, on = picks.includes(i), c = p.n?.[n], share = c && p.people ? Math.round((c / p.people) * 100) : 0, x = p.x?.[n] ?? {}, tall = look === "tiles" || look === "big";
        const words = x.d && o === dayWords(x.d) && tall && !x.img ? [dayParts(x.d).week, dayParts(x.d).time].filter(Boolean).join(", ") : o;
        const score = p.n && <span className="shrink-0 tabular-nums"><b>{c}</b> <span className={dim}>{share}%</span></span>;
        // eslint-disable-next-line @next/next/no-img-element -- a private file, already small
        const pic = (cls: string) => x.img && (urls[x.img] ? <img src={urls[x.img]} alt="" loading="lazy" className={`relative block ${cls}`} /> : <span aria-hidden className={`relative block bg-[color:var(--p-hint-bg)] ${cls}`} />);
        const bar = p.n && <span aria-hidden className="absolute inset-y-0 left-0 bg-[#7c3aed] opacity-25 transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${((c ?? 0) / most) * 100}%` }} />;
        const tick = <span aria-hidden className={`font-bold ${on ? "" : look === "chips" ? "hidden" : "opacity-0"}`}>✓</span>;
        const inner = tall ? (
          <>
            {x.img ? <>{pic(look === "big" ? "max-h-[22em] min-h-[6em] w-full bg-[color:var(--p-hint-bg)] object-contain" : "aspect-[4/3] w-full bg-[color:var(--p-hint-bg)] object-contain")}{x.d && <Leaf d={x.d} className="absolute left-[0.4em] top-[0.4em] shadow" />}</>
              : x.d && <span className="grid place-items-center pt-[0.7em]"><Leaf d={x.d} className="text-[1.5em]" /></span>}
            <span className="relative mt-auto block px-[0.6em] py-[0.45em]">{bar}<span className="relative flex items-baseline gap-[0.4em]">{tick}<span className={`min-w-0 flex-1 [overflow-wrap:anywhere] ${x.d && !x.img ? "text-center" : ""}`}>{words}{x.d && o !== dayWords(x.d) && <span className={`block text-[0.88em] font-normal ${dim}`}>{x.img ? dayWords(x.d) : [dayParts(x.d).week, dayParts(x.d).time].filter(Boolean).join(", ")}</span>}</span>{!score && x.d && !x.img && <span aria-hidden className="w-[0.8em]" />}</span>{score && <span className="relative block text-right">{score}</span>}</span>
          </>
        ) : (
          <>
            {bar}
            <span className={`relative flex gap-[0.5em] ${x.img || x.d ? "items-center" : "items-baseline"}`}>{tick}{pic(look === "chips" ? "size-[1.8em] shrink-0 rounded-[0.3em] object-cover" : "size-[3em] shrink-0 rounded-[0.3em] object-cover")}{x.d && look === "list" && <Leaf d={x.d} className="shrink-0 text-[0.8em]" />}<span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{o}{x.d && o !== dayWords(x.d) && <span className={`block text-[0.88em] font-normal ${dim}`}>{dayWords(x.d)}</span>}</span>{score}</span>
          </>
        );
        const cls = `relative overflow-hidden rounded-[0.5em] border text-left ${tall ? "flex h-full w-full flex-col" : "block w-full px-[0.6em] py-[0.45em]"} ${on ? "border-2 border-[#7c3aed] font-semibold" : "border-[color:var(--p-border-strong)]"}`;
        return <li key={n} className={tall ? "flex min-w-0 flex-col" : "min-w-0"}>{tv || over || out ? <div className={cls}>{inner}</div> : <button type="button" aria-pressed={on} disabled={busy} onClick={() => tap(i)} className={`${cls} hover:border-[#7c3aed]`}>{inner}</button>}
          {names && !!p.who?.[n]?.length && <span className={`block px-[0.6em] text-[0.88em] ${dim}`}>{p.who[n].join(", ")}</span>}</li>;
      })}</ul>
      {p.multi && mine && !over && <button type="button" disabled={busy} className={`${solid} mt-[0.4em]`} onClick={() => vote(picks)}>Vote</button>}
      {err && <p role="alert" className="m-0! mt-[0.35em] text-[color:var(--p-error-text)]">{err}</p>}
      <div className={`mt-[0.35em] flex flex-wrap items-center gap-x-[0.8em] gap-y-[0.2em] text-[0.88em] ${dim}`}>
        <span>{p.people} {p.people === 1 ? "person" : "people"} voted{note ? ` · ${note}` : over ? " · Closed" : p.closes ? ` · Closes ${whenText(p.closes, false, now)}` : ""}{!p.n && !over && !out ? " · Vote to see the results" : p.multi && !over && !out ? " · Pick as many as you like" : ""}</span>
        {p.named && p.who && <button type="button" className="underline" aria-expanded={names} onClick={() => setNames(!names)}>{names ? "Hide names" : "Who picked what"}</button>}
        {p.named && !p.who && !tv && <span>Names are shown with the answers</span>}
        {p.run && <button type="button" className="underline" disabled={busy} onClick={() => run(() => rpc("dash_poll_set", { p_poll: p.id, p_do: over ? "open" : "close" }))}>{over ? "Open again" : "Close"}</button>}
        {p.edit && onWindow && <button type="button" className="underline" onClick={() => onWindow({ k: "edit", p })}>Edit</button>}
        {p.del && !!p.rev && onWindow && <button type="button" className="underline" onClick={() => onWindow({ k: "log", p })}>Edit history</button>}
        {p.del && onDelete && <button type="button" className="underline" onClick={onDelete}>Delete</button>}
      </div>
    </section>
  );
}
