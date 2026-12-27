"use client";
// Our own matches: what's next, which color we are, and when to queue. Shown on Scouting > Overview and on the
// competition's Team Events page; the pit screen (/pit) uses the same parts. Sizes are in em, so a TV can scale them.
// Times are live from Nexus when the event uses it, otherwise estimates from the schedule.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { Live } from "@/lib/nexus";
import { NexusLink } from "./NexusLink";
import { errMsg, rpc, sb } from "@/lib/inventory-client";
import { BLUE_BG, RED_BG, STALE, callFor, clock, colorOf, dayRows, expected, inMinutes, isRed, station, when, type Day, type Row } from "@/lib/match-day";
import { OUR_TEAM, matchName } from "@/lib/scouting";

const muted = "text-[color:var(--p-text-muted)]";

/**
 * The time now, and Nexus's answer for the current event. Asks every 45 seconds while the page is in view, and right away
 * when Nexus told us about a change.
 */
export function useLive(day: Day | null, off = false): { live: Live | null; now: number } {
  const [live, setLive] = useState<Live | null>(null);
  const [now, setNow] = useState(0);
  const id = day?.active && !off ? day.id : null;
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const t = setInterval(tick, 10_000);
    Promise.resolve().then(tick);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!id) return;
    let on = true;
    // The shared copy can be a minute behind what Nexus just sent, so an older answer never replaces a newer one.
    const take = (r: Live | null) => setLive((p) => (p?.event === id && (r ? r.event === id && p.asOf > r.asOf : Date.now() - p.asOf < 120_000) ? p : r?.event === id ? r : null));
    const look = async () => {
      if (document.visibilityState !== "visible") return;
      setNow(Date.now());
      // Sends no cookies, so the shared copy can answer. With no connection, the last answer stays.
      const r = await fetch("/api/scouting/live", { credentials: "omit" }).then((x) => (x.ok ? (x.json() as Promise<Live | null>) : undefined)).catch(() => undefined);
      if (on && r !== undefined) take(r);
    };
    look();
    const t = setInterval(look, 45_000);
    const told = () => { rpc<Live | null>("sct_live_now", {}).then((r) => { if (on && r) { setNow(Date.now()); take(r); } }).catch(() => {}); };
    const client = sb(), ch = client.channel("scouting-live").on("broadcast", { event: "live" }, told).subscribe();
    document.addEventListener("visibilitychange", look);
    return () => { on = false; clearInterval(t); document.removeEventListener("visibilitychange", look); client.removeChannel(ch); };
  }, [id]);
  return { live: live && live.event === id ? live : null, now };
}

export function ColorPill({ r }: { r: Row }) {
  return <span className="inline-block whitespace-nowrap rounded-full px-[0.7em] py-[0.15em] text-[0.8em] font-bold text-white" style={{ background: colorOf(r) }}>{isRed(r) ? "Red" : "Blue"}</span>;
}

/** Pit → queue → on deck → field, with Nexus's times or our estimates. */
export function Steps({ r }: { r: Row }) {
  if (!r.queue) return null;
  const at = { done: 4, field: 3, deck: 2, queue: 1, soon: 0, later: 0 }[r.state];
  const steps: [string, number | null][] = [["In the pit", null], ["Queue", r.queue], ["On deck", r.deck], ["On the field", r.field]];
  return (
    <ol aria-label="Where we should be" className="m-0 grid list-none grid-cols-4 gap-[0.4em] p-0 text-center leading-tight">
      {steps.map(([t, time], i) => (
        <li key={t} aria-current={i === at ? "step" : undefined} className={i > at ? muted : ""}>
          <span aria-hidden className="mb-[0.4em] block h-[0.4em] rounded-full" style={{ background: i <= at ? colorOf(r) : "var(--p-border)" }} />
          <span className={`block text-[0.85em] ${i === at ? "font-bold" : ""}`}>{t}</span>
          {time !== null && <span className="block tabular-nums">{i <= at ? "✓" : `${r.est ? "~" : ""}${clock(time)}`}</span>}
        </li>
      ))}
    </ol>
  );
}

/** Both alliances, ours first. Teams are in station order. */
export function Sides({ r, names }: { r: Row; names: Record<string, string> }) {
  const red = isRed(r);
  return (
    <div className="grid grid-cols-1 gap-[0.7em] sm:grid-cols-2">
      {[red, !red].map((side, i) => (
        <div key={i} className="overflow-hidden rounded-[0.7em] border-2" style={{ borderColor: side ? RED_BG : BLUE_BG }}>
          <div className="px-[0.8em] py-[0.3em] text-[0.85em] font-bold text-white" style={{ background: side ? RED_BG : BLUE_BG }}>{i ? "Against" : "Our alliance"} · {side ? "Red" : "Blue"}</div>
          <ol className="m-0 list-none p-0">
            {(side ? r.red : r.blue).map((n) => (
              <li key={n} className="flex items-baseline gap-[0.6em] border-t border-[color:var(--p-border)] px-[0.8em] py-[0.35em] first:border-0">
                <b className="min-w-[3.2em] text-[1.15em] tabular-nums">{n}</b><span className={`min-w-0 truncate ${n === OUR_TEAM ? "font-bold" : ""}`}>{n === OUR_TEAM ? "Us" : names[n] ?? ""}</span>
              </li>
            ))}
          </ol>
        </div>
      ))}
    </div>
  );
}

/**
 * Shown when Nexus isn't there: where the times come from, and a way to say when a match really started, which moves the
 * matches after it.
 */
export function EventClock({ day, now, save }: { day: Day; now: number; save: (match: string | null, at: number | null) => Promise<void> }) {
  const all = expected(day), c = day.clock && all.get(day.clock.k) ? day.clock : null, today = new Date(now).toDateString();
  const list = [...all].filter(([, x]) => new Date(x.planned).toDateString() === today);
  const [open, setOpen] = useState(false), [f, setF] = useState({ k: "", at: "" }), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const hhmm = (t: number) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
  // Most likely the match on the field: the last one that should have started.
  const start = () => { const k = list.filter(([, x]) => x.start <= now).at(-1)?.[0] ?? list[0]?.[0] ?? ""; setF({ k, at: hhmm(now) }); setErr(null); setOpen(true); };
  const go = async (k: string | null, at: number | null) => { setBusy(true); setErr(null); try { await save(k, at); setOpen(false); } catch (e) { setErr(errMsg(e)); } setBusy(false); };
  const used = c && new Date(c.at).toDateString() === today ? c : null, late = used ? inMinutes(used.at, all.get(used.k)!.planned) : 0;
  const btn = "min-h-[2.6em] rounded-lg border border-[color:var(--p-border-strong)] px-[0.9em] font-semibold disabled:opacity-60", box = "mt-1 block min-h-[2.6em] w-full rounded-lg border border-[color:var(--p-border-strong)] bg-[color:var(--p-input-bg)] px-2 text-[color:var(--p-text)]";
  if (!all.size) return <p className={`mb-0 ${muted}`}>No planned times yet. They come with the schedule.</p>;
  return (
    <section aria-label="Estimated times">
      <p className="mb-0"><b>{used ? (Math.abs(late) < 1 ? "Running on time" : `Running ${Math.abs(late)} min ${late > 0 ? "late" : "early"}`) : "Estimated times"}</b> <span className={muted}>{used ? `${matchName(used.k)} started at ${clock(used.at)}${used.by ? `, from ${used.by}` : ""}.` : "from the schedule."} We queue about 15 minutes before a match and go on deck about 7 before.</span></p>
      {open ? (
        <form className="mt-[0.7em] grid gap-[0.7em]" onSubmit={(e) => {
          e.preventDefault();
          const [h, m] = f.at.split(":").map(Number), d = new Date(now); d.setHours(h ?? 0, m ?? 0, 0, 0);
          if (d.getTime() > now + 5 * 60_000) return setErr("That time hasn't come yet. Enter when the match started.");
          go(f.k, d.getTime());
        }}>
          <div className="grid grid-cols-1 gap-[0.7em] min-[380px]:grid-cols-2">
            <label className="min-w-0 font-semibold">Match<select required className={box} value={f.k} onChange={(e) => setF({ ...f, k: e.target.value })}>{list.map(([k, x]) => <option key={k} value={k}>{matchName(k)} (planned {clock(x.planned)})</option>)}</select></label>
            <label className="min-w-0 font-semibold">Started at<input required type="time" className={box} value={f.at} onChange={(e) => setF({ ...f, at: e.target.value })} /></label>
          </div>
          <div className="flex flex-wrap gap-[0.6em]"><button className={`${btn} !border-transparent bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]`} disabled={busy}>{busy ? "Saving…" : "Shift the times"}</button><button type="button" className={btn} onClick={() => setOpen(false)}>Cancel</button></div>
        </form>
      ) : list.length > 0 && (
        <div className="mt-[0.6em] flex flex-wrap gap-[0.6em]"><button type="button" className={btn} onClick={start}>{used ? "Update" : "Running early or late?"}</button>{used && <button type="button" className={btn} disabled={busy} onClick={() => go(null, null)}>Back to the schedule</button>}</div>
      )}
      {err && <p role="alert" className="mb-0 mt-2 text-[color:var(--p-error-text)]">{err}</p>}
    </section>
  );
}

export function MatchDay({ portal, className = "", manage = false, scan = false }: { portal?: string; className?: string; /** May manage events. */ manage?: boolean; /** Start with the Nexus scanner open. */ scan?: boolean }) {
  const [day, setDay] = useState<Day | null>(null);
  const { live, now } = useLive(day);
  // Linking to Nexus comes first while it's missing. It stays there once linked, so the message doesn't jump away.
  const [top, setTop] = useState<boolean | null>(null);
  const load = useCallback(() => rpc<Day | null>("sct_match_day", { p_portal: portal ?? null }), [portal]);
  useEffect(() => {
    let on = true;
    // Not set up yet, or no permission: the page is fine without the panel.
    const look = () => { load().then((x) => { if (on) { setDay(x); setTop((t) => t ?? x?.linked === false); } }).catch(() => {}); };
    look();
    // Someone in the pit may move the times.
    const again = setInterval(() => { if (document.visibilityState === "visible") look(); }, 120_000);
    return () => { on = false; clearInterval(again); };
  }, [load]);
  // Members without the Competition app see this on the Team Events page, so only show the button to those who may use it.
  const [may, setMay] = useState(false);
  useEffect(() => { rpc<boolean>("sct_can", { want: "open_app" }).then((x) => setMay(x === true)).catch(() => {}); }, []);
  const change = async (fn: string, args: Record<string, unknown>) => { await rpc(fn, { p_event: day?.id, ...args }); setDay(await load()); };
  const nexus = day && may && !portal && day.active && day.linked !== undefined && (
    <div className="portal-surface mb-4 rounded-2xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-4 text-sm text-[color:var(--p-text)] empty:hidden">
      <NexusLink day={day} start={scan} link={(c) => change("sct_nexus_link", { p_token: null, p_key: c.event, p_team: c.team, p_code: c.key })} member={{ manage, forget: () => change("sct_nexus_forget", {}) }} />
    </div>
  );
  return day && now ? <>{top && nexus}<MatchDayView day={day} live={live} now={now} className={className} onClock={may && day.active ? async (k, at) => { await rpc("sct_pit_clock", { p_token: null, p_event: day.id, p_match: k, p_at: at && new Date(at).toISOString() }); setDay(await load()); } : undefined} />{!top && <div className="mt-4">{nexus}</div>}</> : null;
}

export function MatchDayView({ day, live, now, className = "", onClock, pitLink = true }: { day: Day; live: Live | null; now: number; className?: string; /** Off where the panel is already part of the pit screens. */ pitLink?: boolean; onClock?: (match: string | null, at: number | null) => Promise<void> }) {
  const all = dayRows(day, live, now);
  if (!all.length) return null;
  const [next, ...after] = all.filter((r) => r.state !== "done");
  const isLive = !!live?.ours.length;
  const call = next && callFor(next, now);
  const time = (r: Row) => (r.state === "done" ? "Played" : r.queue && r.start && new Date(r.start).toDateString() === new Date(now).toDateString() ? `Queue ${r.est ? "~" : ""}${clock(r.queue)}` : r.est && r.planned ? r.planned : r.queue ? `Queue ${when(r.queue, now)}` : r.start ? clock(r.start) : r.planned ?? "");
  const against = (r: Row) => (isRed(r) ? r.blue : r.red).join(", ");
  const line = (r: Row, i: number) => (
    <li key={`${r.name}${i}`} className={`grid grid-cols-[5.5rem_3.5rem_1fr] items-center gap-x-3 border-t border-[color:var(--p-border)] py-2 sm:grid-cols-[6rem_4rem_9rem_1fr] ${r.state === "done" ? "opacity-65" : ""}`}>
      <b>{r.name}</b><span><ColorPill r={r} /></span><span className="tabular-nums">{time(r)}</span><span className={`col-span-3 text-sm sm:col-span-1 ${muted}`}>against {against(r)}</span>
    </li>
  );
  return (
    <section aria-label="Match day" className={`portal-surface overflow-hidden rounded-2xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] text-[color:var(--p-text)] ${className}`}>
      {next && call ? (
        <div className="grid gap-x-6 gap-y-3 px-4 py-4 text-white sm:grid-cols-[1fr_auto] sm:items-center sm:px-6" style={{ background: colorOf(next) }}>
          <div>
            <div className="text-3xl font-extrabold leading-tight sm:text-4xl">{next.name}</div>
            <div className="mt-1 text-lg font-semibold">{isRed(next) ? "Red" : "Blue"} bumpers · Station {station(next)}</div>
          </div>
          <div className="sm:text-right">
            <div className="text-sm font-semibold">{call.title}</div>
            <div className="text-2xl font-extrabold leading-tight sm:text-3xl">{call.big}</div>
            {call.small && <div className="text-sm">{call.small}</div>}
          </div>
        </div>
      ) : <p className="mb-0 px-4 pt-4 font-display text-xl font-bold sm:px-6">All {all.length} of our scheduled matches are played</p>}
      <div className="grid gap-5 p-4 sm:px-6 sm:py-5">
        {next && <Steps r={next} />}
        {next && <Sides r={next} names={day.teams} />}
        {live?.news.map((n) => <p key={`${n.at}${n.text}`} className="mb-0 rounded-lg border border-[color:var(--p-hint-border)] bg-[color:var(--p-hint-bg)] px-3 py-2 text-sm">📣 {n.text}{n.at ? <span className={muted}> · {clock(n.at)}</span> : null}</p>)}
        {after.length > 0 && <div><h3 className="mb-1 font-display text-lg font-bold text-[color:var(--p-text)]">After that</h3><ul className="mb-0 list-none p-0">{after.slice(0, 3).map(line)}</ul></div>}
        <details>
          <summary className="cursor-pointer font-semibold">All our matches ({all.length})</summary>
          <ul className="mb-0 mt-2 list-none p-0">{all.map(line)}</ul>
        </details>
        {!isLive && onClock && next && <div className="rounded-lg border border-[color:var(--p-border)] p-3 text-sm"><EventClock day={day} now={now} save={onClock} /></div>}
        <div className={`flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 text-xs ${muted}`}>
          <span>{isLive ? <>{[live!.onField && `On the field: ${live!.onField}`, live!.queuing && `Queuing: ${live!.queuing}`].filter(Boolean).join(" · ")}<br />{now - live!.asOf > STALE ? "⚠ These times may be old. " : ""}Live from <a href="https://frc.nexus" target="_blank" rel="noreferrer" className="underline">Nexus</a>, updated {clock(live!.asOf)}.</>
            : onClock ? "Live times from Nexus take over when the event uses it." : "Estimated from the schedule. Live times show up here when the event uses Nexus."}</span>
          {day.active && pitLink && <span className="flex flex-wrap gap-x-4 text-sm font-semibold"><a href="/pit-crew?report=1" className="underline">Report a robot problem</a><Link href="/pit" className="underline">Open the pit screen</Link></span>}
        </div>
      </div>
    </section>
  );
}
