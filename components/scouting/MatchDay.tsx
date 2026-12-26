"use client";
// Our own matches: what's next, which color we are, and when to queue. Shown on Scouting > Overview and on the
// competition's Team Events page; the pit screen (/pit) uses the same parts. Sizes are in em, so a TV can scale them.
// Times are live from Nexus when the event uses it, otherwise the planned ones.
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Live } from "@/lib/nexus";
import { rpc } from "@/lib/inventory-client";
import { BLUE_BG, RED_BG, STALE, callFor, clock, colorOf, dayRows, isRed, station, type Day, type Row } from "@/lib/match-day";
import { OUR_TEAM } from "@/lib/scouting";

const muted = "text-[color:var(--p-text-muted)]";

/** The time now, and Nexus's answer for the current event. Asks every 45 seconds while the page is in view. */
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
    const look = async () => {
      if (document.visibilityState !== "visible") return;
      setNow(Date.now());
      // Sends no cookies, so the shared copy can answer. With no connection, the last answer stays.
      const r = await fetch("/api/scouting/live", { credentials: "omit" }).then((x) => (x.ok ? (x.json() as Promise<Live | null>) : undefined)).catch(() => undefined);
      if (on && r !== undefined) setLive(r && r.event === id ? r : null);
    };
    look();
    const t = setInterval(look, 45_000);
    document.addEventListener("visibilitychange", look);
    return () => { on = false; clearInterval(t); document.removeEventListener("visibilitychange", look); };
  }, [id]);
  return { live: live && live.event === id ? live : null, now };
}

export function ColorPill({ r }: { r: Row }) {
  return <span className="inline-block whitespace-nowrap rounded-full px-[0.7em] py-[0.15em] text-[0.8em] font-bold text-white" style={{ background: colorOf(r) }}>{isRed(r) ? "Red" : "Blue"}</span>;
}

/** Pit → queue → on deck → field, with Nexus's times. */
export function Steps({ r }: { r: Row }) {
  if (!r.queue) return null;
  const at = { done: 4, field: 3, deck: 2, queue: 1, soon: 0, later: 0 }[r.state];
  const steps: [string, number | null][] = [["In the pit", null], ["Queue", r.queue], ["On deck", r.deck], ["On the field", r.field]];
  return (
    <ol aria-label="Where we should be" className="m-0 grid list-none grid-cols-4 gap-[0.4em] p-0 text-center leading-tight">
      {steps.map(([t, when], i) => (
        <li key={t} aria-current={i === at ? "step" : undefined} className={i > at ? muted : ""}>
          <span aria-hidden className="mb-[0.4em] block h-[0.4em] rounded-full" style={{ background: i <= at ? colorOf(r) : "var(--p-border)" }} />
          <span className={`block text-[0.85em] ${i === at ? "font-bold" : ""}`}>{t}</span>
          {when !== null && <span className="block tabular-nums">{i <= at ? "✓" : clock(when)}</span>}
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

export function MatchDay({ portal, className = "" }: { portal?: string; className?: string }) {
  const [day, setDay] = useState<Day | null>(null);
  const { live, now } = useLive(day);
  useEffect(() => {
    let on = true;
    // Not set up yet, or no permission: the page is fine without the panel.
    rpc<Day | null>("sct_match_day", { p_portal: portal ?? null }).then((x) => { if (on) setDay(x); }).catch(() => {});
    return () => { on = false; };
  }, [portal]);
  return day && now ? <MatchDayView day={day} live={live} now={now} className={className} /> : null;
}

export function MatchDayView({ day, live, now, className = "" }: { day: Day; live: Live | null; now: number; className?: string }) {
  const all = dayRows(day, live, now);
  if (!all.length) return null;
  const [next, ...after] = all.filter((r) => r.state !== "done");
  const isLive = !!live?.ours.length;
  const call = next && callFor(next, now);
  const time = (r: Row) => (r.state === "done" ? "Played" : r.queue ? `Queue ${clock(r.queue)}` : r.start ? clock(r.start) : r.planned ?? "");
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
        <div className={`flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 text-xs ${muted}`}>
          <span>{isLive ? <>{[live!.onField && `On the field: ${live!.onField}`, live!.queuing && `Queuing: ${live!.queuing}`].filter(Boolean).join(" · ")}<br />{now - live!.asOf > STALE ? "⚠ These times may be old. " : ""}Live from <a href="https://frc.nexus" target="_blank" rel="noreferrer" className="underline">Nexus</a>, updated {clock(live!.asOf)}.</>
            : "Planned times. Queue times show up here when the event uses Nexus."}</span>
          {day.active && <Link href="/pit" className="text-sm font-semibold underline">Open the pit screen</Link>}
        </div>
      </div>
    </section>
  );
}
