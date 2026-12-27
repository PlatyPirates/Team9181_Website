"use client";
// The widgets that change while you watch: our matches, scouting, batteries, polls, shout-outs, countdowns, weather and the drive.
import Link from "next/link";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ColorPill, Steps, useLive } from "@/components/scouting/MatchDay";
import { BLUE_BG, RED_BG, batteryFacts, callFor, dayRows, isRed, until, type Battery, type BatteryUse, type Day, type Row as MatchRow } from "@/lib/match-day";
import type { Live } from "@/lib/nexus";
import { errMsg, rpc } from "@/lib/dashboard-client";
import { OUR_TEAM, STATIONS, matchName } from "@/lib/scouting";
import { clockTime, hms, tripKey, whenText, type Cfg, type FlaggedData, type Item, type PollData, type Scouted, type ShoutData, type SoFar, type TripData } from "@/lib/dashboard";
import { toast } from "@/app/portal/inventory/_components/ui";
import { useDash, useNow } from "./ctx";
import { dim, Gate, Meter, press, Row, Rows, solid, upcoming, useSource } from "./parts";

// ------------------------------------------------------------------ our matches
const LiveCtx = createContext<{ live: Live | null; now: number }>({ live: null, now: 0 });
/** Nexus's queue times, asked for once however many widgets use them. */
export function LiveDay({ day, on, children }: { day: Day | null; on: boolean; children: ReactNode }) {
  const v = useLive(day, !on), value = useMemo(() => ({ live: v.live, now: v.now }), [v.live, v.now]);
  return <LiveCtx value={value}>{children}</LiveCtx>;
}
const NO_EVENT = "No event is running in Competition.";

function Alliance({ r, names, ours }: { r: MatchRow; names: Record<string, string>; ours: boolean }) {
  const red = isRed(r) === ours, color = red ? RED_BG : BLUE_BG;
  return (
    <div className="min-w-0 overflow-hidden rounded-[0.5em] border-2" style={{ borderColor: color }}>
      <div className="px-[0.6em] py-[0.15em] text-[0.85em] font-bold text-white" style={{ background: color }}>{ours ? "With us" : "Against"}</div>
      <ul className="m-0! px-[0.6em] py-[0.25em]">{(red ? r.red : r.blue).filter((t) => t !== OUR_TEAM).map((t) => <li key={t} className="flex min-w-0 items-baseline gap-[0.5em]"><b className="tabular-nums">{t}</b><span className={`truncate text-[0.88em] ${dim}`}>{names[t] ?? ""}</span></li>)}</ul>
    </div>
  );
}
export function NextMatch() {
  const s = useSource<{ day: Day | null }>("match"), { live, now: at } = useContext(LiveCtx), { event, tv } = useDash(), clock = useNow(30_000);
  return <Gate of={s} empty={!s.v?.day && NO_EVENT}>{({ day }) => {
    const now = at || clock, rows = dayRows(day!, live, now), r = rows.find((x) => x.state !== "done"), after = r && rows[rows.indexOf(r) + 1];
    if (!r) return <p className="m-0!">{rows.length ? "All our matches here are played." : <>{day!.name}{event?.starts && !event.today ? ` starts ${whenText(`${event.starts}T18:00:00Z`, true, now)}` : ""}. The match schedule isn&apos;t out yet.</>}</p>;
    const c = callFor(r, now), hot = r.state === "queue" || r.state === "deck" || r.state === "field";
    return (
      <div className="flex min-h-full flex-col gap-[0.7em]">
        <div className={`flex items-start justify-between gap-[0.6em] rounded-[0.6em] ${hot ? "border-3 border-[#ffcf33] p-[0.5em]" : ""}`}>
          <div className="min-w-0"><span className={`block ${dim}`}>{c.title}</span><b className="block font-display text-[2.1em] leading-none tabular-nums">{c.big}</b>{c.small && <span className={`mt-[0.2em] block ${dim}`}>{c.small}</span>}</div>
          <div className="shrink-0 text-right"><b className="block">{r.name}</b><ColorPill r={r} /></div>
        </div>
        <Steps r={r} />
        <div className="grid grid-cols-2 gap-[0.6em]"><Alliance r={r} names={day!.teams} ours /><Alliance r={r} names={day!.teams} ours={false} /></div>
        {after && <p className={`m-0! mt-auto ${dim}`}>Then {after.name}, {isRed(after) ? "red" : "blue"}{after.start && until(after.start, now) ? `, in ${until(after.start, now)}` : ""}{!tv && <> · <Link href="/portal/scouting" prefetch={false} className="text-[color:var(--p-accent)]!">Match day</Link></>}</p>}
      </div>
    );
  }}</Gate>;
}

export function EventSoFar() {
  const s = useSource<SoFar>("sofar"), now = useNow(60_000);
  return <Gate of={s} empty={!s.v?.name && NO_EVENT}>{(d) => {
    const m = d.m ?? [], won = m.filter((x) => x[1] > x[2]).length, tie = m.filter((x) => x[1] === x[2]).length;
    // Our own count covers playoffs and works before the official one arrives.
    const rec = d.us?.record ?? [won, m.length - won - tie, tie];
    if (!m.length && !d.us?.rank) return <p className="m-0!">No scores from {d.name} yet.</p>;
    return (
      <div className="grid gap-[0.6em]">
        <div className="flex flex-wrap gap-x-[1.1em] gap-y-[0.3em]">
          {!!d.us?.rank && <div><b className="block font-display text-[2em] leading-none tabular-nums">#{d.us.rank}</b><span className={dim}>{d.n ? `of ${d.n}` : "rank"}</span></div>}
          <div><b className="block font-display text-[2em] leading-none tabular-nums">{rec[0]}-{rec[1]}{rec[2] ? `-${rec[2]}` : ""}</b><span className={dim}>won-lost{rec[2] ? "-tied" : ""}</span></div>
          {d.us?.rp !== undefined && <div><b className="block font-display text-[2em] leading-none tabular-nums">{Math.round(d.us.rp * 100) / 100}</b><span className={dim}>ranking points a match</span></div>}
        </div>
        <Rows>{[...m].reverse().slice(0, 8).map(([k, us, them]) => <li key={k} className="flex items-baseline gap-[0.6em] py-[0.35em]"><span className="min-w-0 flex-1 truncate">{matchName(k)}</span><span className="tabular-nums"><b>{us}</b>-{them}</span><b className="w-[3em] text-right">{us > them ? "Won" : us < them ? "Lost" : "Tied"}</b></li>)}</Rows>
        {d.at && <p className={`m-0! text-[0.88em] ${dim}`}>Official scores checked {whenText(d.at, false, now)}</p>}
      </div>
    );
  }}</Gate>;
}

const STATION: Record<string, string> = Object.fromEntries(STATIONS.map((x) => [x, `${x[0] === "r" ? "Red" : "Blue"} ${x[1]}`]));
export function ScoutingProgress() {
  const s = useSource<Scouted>("scouted");
  return <Gate of={s} empty={!s.v?.name && NO_EVENT}>{(d) => (
    <div className="grid gap-[0.7em]">
      {d.of > 0 ? <Meter label="Robots scouted" value={d.seen} goal={d.of} color="#0f766e" /> : <p className={`m-0! ${dim}`}>No matches played yet.</p>}
      {d.teams > 1 && <Meter label="Pits visited" value={d.teams - 1 - d.pits.length} goal={d.teams - 1} color="#0f766e" />}
      {!!d.missed.length && <div><b className="block text-[color:var(--p-error-text)]">Robots missed</b><span>{d.missed.map(([k, n]) => `${matchName(k)}: ${n}`).join(", ")}</span></div>}
      {d.on.map((x, i) => (
        <div key={x.k}><b className="block">{i ? "Then" : "On now"}: {matchName(x.k)}</b>
          {x.who.length ? <ul className="m-0! grid grid-cols-2 gap-x-[0.8em]">{x.who.map(([st, n]) => <li key={st + n} className="flex min-w-0 gap-[0.4em]"><span className={`shrink-0 ${dim}`}>{STATION[st] ?? st}</span><span className="truncate">{n}</span></li>)}</ul>
            : <span className={dim}>Nobody&apos;s on the schedule for it.</span>}</div>
      ))}
      {!!d.pits.length && <div><b className="block">Pits left</b><span className="tabular-nums">{d.pits.slice(0, 40).join(", ")}{d.pits.length > 40 ? ` and ${d.pits.length - 40} more` : ""}</span></div>}
    </div>
  )}</Gate>;
}

export function BatteryBoard() {
  const s = useSource<{ day: Day | null; list: Battery[]; uses: Pick<BatteryUse, "event" | "match" | "battery" | "trouble">[] }>("batteries"), { live, now: at } = useContext(LiveCtx), clock = useNow(30_000);
  return <Gate of={s} empty={!s.v?.list.length && "No batteries in Competition yet."}>{(d) => {
    const now = at || clock, rows = d.day ? dayRows(d.day, live, now) : [], next = rows.find((r) => r.state !== "done");
    const all = d.list.map((b) => ({ b, x: batteryFacts(b, d.uses as BatteryUse[], rows, d.day?.id, now) }));
    // One without problems, rested the longest. One that hasn't run here is the most rested of all.
    const pick = all.filter((q) => q.b.status === "ok" && !q.x.ahead.length).sort((a, z) => Number(a.x.trouble > 0) - Number(z.x.trouble > 0) || (z.x.rest ?? 9999) - (a.x.rest ?? 9999))[0];
    const place = (q: (typeof all)[number]): [string, string, number] => {
      const set = q.x.ahead[0];
      if (q.b.status === "out") return ["#dc2626", "Don't use", 4];
      if (set) return ["#257de0", set.key === next?.key ? "In the robot" : `Set for ${set.name}`, 0];
      const rest = q.x.rest === null ? "Not run here yet" : `Resting ${q.x.rest < 60 ? `${q.x.rest} min` : `${Math.floor(q.x.rest / 60)} h ${q.x.rest % 60} min`}`;
      return q.b.status === "watch" ? ["#d97706", `Watch it · ${rest}`, 3] : ["#15803d", rest, 2];
    };
    return (
      <div className="grid gap-[0.4em]">
        {pick && <p className="m-0! rounded-[0.5em] bg-[color:var(--p-hint-bg)] px-[0.6em] py-[0.4em]">Use next: <b className="text-[1.15em]">{pick.b.label}</b></p>}
        <Rows>{all.map((q) => ({ q, p: place(q) })).sort((a, z) => a.p[2] - z.p[2]).map(({ q, p }) => <Row key={q.b.id} title={q.b.label} note={<>{p[1]}{q.x.trouble ? ` · ${q.x.trouble} ${q.x.trouble === 1 ? "problem" : "problems"}` : ""}</>} dot={p[0]} late={q.b.status === "out"} />)}</Rows>
      </div>
    );
  }}</Gate>;
}

// ------------------------------------------------------------------ polls
export function Polls() {
  const s = useSource<PollData[]>("polls"), { again, ask, tv, canPoll } = useDash(), now = useNow(30_000);
  const [mine, setMine] = useState<Record<string, number[]>>({}), [busy, setBusy] = useState(""), [names, setNames] = useState("");
  const run = async (id: string, f: () => Promise<unknown>) => {
    setBusy(id);
    try { await f(); await again(["polls"]); setMine((m) => { const c = { ...m }; delete c[id]; return c; }); } catch (e) { toast({ text: errMsg(e), bad: true }); }
    setBusy("");
  };
  return <Gate of={s}>{(list) => (
    <div className="grid gap-[1em]">
      {!list.length && <p className={`m-0! ${dim}`}>No poll right now.</p>}
      {list.map((p) => {
        const over = p.over || (!!p.closes && Date.parse(p.closes) <= now), picks = mine[p.id] ?? p.mine ?? [], most = Math.max(1, ...(p.n ?? []));
        const changed = mine[p.id] !== undefined;
        const tap = (i: number) => {
          if (p.multi) { setMine((m) => ({ ...m, [p.id]: picks.includes(i) ? picks.filter((x) => x !== i) : [...picks, i] })); return; }
          run(p.id, () => rpc("dash_vote", { p_poll: p.id, p_picks: picks.includes(i) ? [] : [i] }));
        };
        return (
          <section key={p.id} aria-label={p.q}>
            <b className="block text-[1.1em] leading-snug [overflow-wrap:anywhere]">{p.q}</b>
            <ul className="m-0! mt-[0.4em] grid gap-[0.35em]">{p.o.map((o, n) => {
              const i = n + 1, on = picks.includes(i), c = p.n?.[n], share = c && p.people ? Math.round((c / p.people) * 100) : 0;
              const inner = (
                <>
                  {p.n && <span aria-hidden className="absolute inset-y-0 left-0 bg-[#7c3aed] opacity-25 transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${((c ?? 0) / most) * 100}%` }} />}
                  <span className="relative flex items-baseline gap-[0.5em]"><span aria-hidden className={`font-bold ${on ? "" : "opacity-0"}`}>✓</span><span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{o}</span>{p.n && <span className="shrink-0 tabular-nums"><b>{c}</b> <span className={dim}>{share}%</span></span>}</span>
                </>
              );
              const cls = `relative block w-full overflow-hidden rounded-[0.5em] border px-[0.6em] py-[0.45em] text-left ${on ? "border-2 border-[#7c3aed] font-semibold" : "border-[color:var(--p-border-strong)]"}`;
              return <li key={n}>{tv || over ? <div className={cls}>{inner}</div> : <button type="button" aria-pressed={on} disabled={busy === p.id} onClick={() => tap(i)} className={`${cls} hover:border-[#7c3aed]`}>{inner}</button>}
                {names === p.id && !!p.who?.[n]?.length && <span className={`block px-[0.6em] text-[0.88em] ${dim}`}>{p.who[n].join(", ")}</span>}</li>;
            })}</ul>
            {p.multi && changed && !over && <button type="button" disabled={busy === p.id} className={`${solid} mt-[0.4em]`} onClick={() => run(p.id, () => rpc("dash_vote", { p_poll: p.id, p_picks: picks }))}>Vote</button>}
            <div className={`mt-[0.35em] flex flex-wrap items-center gap-x-[0.8em] gap-y-[0.2em] text-[0.88em] ${dim}`}>
              <span>{p.people} {p.people === 1 ? "person" : "people"} voted{over ? " · Closed" : p.closes ? ` · Closes ${whenText(p.closes, false, now)}` : ""}{!p.n && !over ? " · Vote to see the results" : p.multi && !over ? " · Pick as many as you like" : ""}</span>
              {p.named && p.who && <button type="button" className="underline" aria-expanded={names === p.id} onClick={() => setNames(names === p.id ? "" : p.id)}>{names === p.id ? "Hide names" : "Who picked what"}</button>}
              {p.named && !p.who && !tv && <span>Names are shown with the answers</span>}
              {p.run && <><button type="button" className="underline" onClick={() => run(p.id, () => rpc("dash_poll_set", { p_poll: p.id, p_do: over ? "open" : "close" }))}>{over ? "Open again" : "Close"}</button>
                <button type="button" className="underline" onClick={() => ask({ k: "poll-del", id: p.id, name: p.q })}>Delete</button></>}
            </div>
          </section>
        );
      })}
      {canPoll && !tv && <button type="button" className={`${press} w-fit`} onClick={() => ask({ k: "poll" })}>+ New poll</button>}
    </div>
  )}</Gate>;
}

// ------------------------------------------------------------------ shout-outs
export function Shouts() {
  const s = useSource<ShoutData[]>("shouts"), { again, ask, tv } = useDash(), now = useNow(60_000);
  const drop = async (id: string) => { try { await rpc("dash_unshout", { p_id: id }); await again(["shouts"]); } catch (e) { toast({ text: errMsg(e), bad: true }); } };
  return <Gate of={s}>{(list) => (
    <div className="grid gap-[0.5em]">
      {!tv && <button type="button" className={`${press} w-fit`} onClick={() => ask({ k: "shout" })}>+ Thank someone</button>}
      {!list.length && <p className={`m-0! ${dim}`}>Nobody&apos;s been thanked lately. Be the first.</p>}
      <Rows>{list.map((x) => (
        <li key={x.id} className="flex items-start gap-[0.5em] py-[0.5em]">
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]"><b>{(x.to ?? ["Someone"]).join(", ")}</b><span className="block leading-snug">{x.text}</span><span className={`block text-[0.88em] ${dim}`}>from {x.by ?? "a past member"}, {whenText(x.at, true, now)}</span></span>
          {x.del && !tv && <button type="button" aria-label={`Take down the shout-out to ${(x.to ?? []).join(", ")}`} title="Take down" className={`px-1.5 text-[1.2em] leading-normal ${dim}`} onClick={() => drop(x.id)}>×</button>}
        </li>
      ))}</Rows>
    </div>
  )}</Gate>;
}

// ------------------------------------------------------------------ season countdown
interface Ahead { id: string; t: string; at: number; allDay: boolean }
/** Calendar events with a countdown, then the widget's own dates. The same thing in both shows once. */
function ahead(d: FlaggedData | null, own: Cfg["dates"], now: number, shared: boolean): Ahead[] {
  const seen = new Set<string>(), out: Ahead[] = [];
  for (const e of d ? upcoming({ ...d, rows: shared ? d.rows.filter((r) => !r.private) : d.rows }, now, 400) : []) {
    if (seen.has(e.id) || Date.parse(e.start) <= now) continue;
    seen.add(e.id); out.push({ id: e.id, t: e.title, at: Date.parse(e.start), allDay: e.allDay });
  }
  const day = (t: number) => new Date(t).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  for (const x of own ?? []) { const at = Date.parse(x.at); if (at > now && x.t && !out.some((o) => day(o.at) === day(at) && (o.t.toLowerCase().includes(x.t.toLowerCase()) || x.t.toLowerCase().includes(o.t.toLowerCase())))) out.push({ id: x.id, t: x.t, at, allDay: false }); }
  return out.sort((a, b) => a.at - b.at);
}
const daysTo = (at: number, now: number) => Math.round((Date.parse(new Date(at).toLocaleDateString("en-CA", { timeZone: "America/Chicago" })) - Date.parse(new Date(now).toLocaleDateString("en-CA", { timeZone: "America/Chicago" }))) / 864e5);
const dayWords = (n: number) => (n === 0 ? "today" : n === 1 ? "tomorrow" : `${n} days`);
export function Season({ cfg }: { cfg: Cfg }) {
  const s = useSource<FlaggedData>("flagged"), { team, tv } = useDash(), slow = useNow(30_000), list = ahead(s.v, cfg.dates, slow, team || !!tv);
  const first = list[0], close = !!first && first.at - slow < 864e5 && !first.allDay, fast = useNow(1000, close), left = first ? (first.at - (close ? fast : slow)) / 1000 : 0, n = first ? daysTo(first.at, slow) : 0;
  if (s.wait) return <Gate of={s}>{() => null}</Gate>;
  if (!first) return <p className={`m-0! ${dim}`}>Nothing to count down to. Tick &quot;Add a countdown&quot; on a calendar event, or add a date in this widget&apos;s settings.</p>;
  return (
    <div className="grid gap-[0.4em]">
      <div><span className="font-medium">{first.t}</span>
        <b className="block font-display text-[2em] leading-tight tabular-nums">{left <= 0 ? "It's time!" : close ? hms(left) : <>{n} <span className="text-[0.6em]">{n === 1 ? "day" : "days"}</span></>}</b>
        <span className={dim}>{whenText(new Date(first.at).toISOString(), first.allDay, slow)}</span></div>
      {list.length > 1 && <ol className="m-0! grid gap-0 border-l-2 border-[color:var(--p-border-strong)] pl-[0.9em]" aria-label="After that">{list.slice(1, 12).map((x) => (
        <li key={x.id} className="relative flex items-baseline gap-[0.6em] py-[0.25em]"><span aria-hidden className="absolute -left-[1.22em] top-[0.65em] size-[0.55em] rounded-full bg-[color:var(--p-accent)]" />
          <span className="min-w-0 flex-1 truncate">{x.t}</span><span className={`shrink-0 ${dim}`}>{new Date(x.at).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" })}</span><b className="min-w-[4.2em] shrink-0 text-right tabular-nums">{dayWords(daysTo(x.at, slow))}</b></li>
      ))}</ol>}
    </div>
  );
}
/** On a page without that widget, so ticking the box on an event always shows somewhere. */
export function CountStrip() {
  const { data, team } = useDash(), now = useNow(30_000), first = ahead((data.flagged as FlaggedData) ?? null, [], now, team)[0];
  if (!first) return null;
  return <p className="mb-3 flex flex-wrap items-baseline gap-x-2 rounded-lg border border-[color:var(--p-border)] bg-[color:var(--p-hint-bg)] px-3 py-2 text-sm text-[color:var(--p-text)]"><b>{first.t}</b><span>{daysTo(first.at, now) < 2 ? dayWords(daysTo(first.at, now)) : `in ${daysTo(first.at, now)} days`}</span><span className={dim}>{whenText(new Date(first.at).toISOString(), first.allDay, now)}</span></p>;
}

// ------------------------------------------------------------------ weather and the drive
/** The weather service's codes (WMO 4677), in a word and a sign. */
const SKY = (c: number): [string, string] => (c === 0 ? ["☀️", "Clear"] : c <= 2 ? ["⛅", "Some clouds"] : c === 3 ? ["☁️", "Cloudy"] : c <= 48 ? ["🌫️", "Fog"] : c <= 57 ? ["🌦️", "Drizzle"] : c <= 67 ? ["🌧️", "Rain"] : c <= 77 ? ["🌨️", "Snow"] : c <= 82 ? ["🌧️", "Showers"] : c <= 86 ? ["🌨️", "Snow showers"] : ["⛈️", "Storms"]);
const mins = (s: number) => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`; };
export function Trip({ cfg }: { cfg: Cfg }) {
  const key = tripKey(cfg), s = useSource<TripData>(key), { again, tv, runs, team } = useDash(), now = useNow(60_000), d = s.v, asked = useRef("");
  // Looked up by the website, once for everyone, and only when what's saved is old.
  useEffect(() => {
    if (!d?.stale || !d.q) return;
    const id = `${key}|${d.q}|${d.from ?? ""}|${Math.floor(Date.now() / 600_000)}`;
    if (asked.current === id) return;
    asked.current = id;
    let on = true;
    fetch("/api/dashboard/trip", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, ...(typeof tv === "string" ? { token: tv } : {}) }) })
      .then((r) => { if (on && r.ok) return again([key]); }).catch(() => {});
    return () => { on = false; };
  }, [d, key, again, tv]);
  return <Gate of={s}>{(d) => {
    if (d.none) return <p className={`m-0! ${dim}`}>No trips coming up. Events in Team Events with an address show here.</p>;
    if (d.gone) return <p className={`m-0! ${dim}`}>This event was called off, or isn&apos;t on your calendar.</p>;
    if (d.private) return <p className={`m-0! ${dim}`}>Personal events aren&apos;t looked up, so their address stays private. Pick a team event.</p>;
    const at = Date.parse(d.at!), from = new Date(at).toLocaleDateString("en-CA", { timeZone: "America/Chicago" }), to = new Date(Math.max(at, Date.parse(d.end!) - 1)).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
    const days = (d.weather?.days ?? []).filter((x) => x.d >= from && x.d <= to).slice(0, 4), early = cfg.early ?? 15, soon = at - now < 15 * 864e5;
    const leave = d.drive && !d.all_day ? new Date(Math.floor((at - (d.drive.secs + early * 60) * 1000) / 300_000) * 300_000).toISOString() : null;
    const maps = d.place ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(d.place)}${d.from ? `&origin=${encodeURIComponent(d.from)}` : ""}` : null;
    return (
      <div className="flex min-h-full flex-col gap-[0.6em]">
        <div><b className="block leading-snug">{tv || !d.href ? d.title : <Link href={d.href} prefetch={false} className="text-[color:var(--p-text)]! no-underline hover:underline">{d.title}</Link>}</b><span className={`[overflow-wrap:anywhere] ${dim}`}>{whenText(d.at!, !!d.all_day, now)}{d.place ? ` · ${d.place}` : ""}</span></div>
        {!d.place ? <p className={`m-0! ${dim}`}>This event has no location yet.</p>
          : !d.found ? <p className={`m-0! ${dim}`}>{d.tried ? "Couldn't find that place. Put a street address, or a city and state, in the event's location." : "Looking it up…"}</p> : (
            <>
              {days.length ? <ul className="m-0! flex flex-wrap gap-[0.5em]">{days.map((x) => {
                const [icon, word] = SKY(x.code);
                return <li key={x.d} className="min-w-[7.5em] flex-1 rounded-[0.5em] bg-[color:var(--p-hint-bg)] px-[0.7em] py-[0.45em]"><span className={dim}>{new Date(`${x.d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" })}</span>
                  <b className="block text-[1.25em] leading-tight tabular-nums"><span aria-hidden>{icon} </span>{Math.round(x.hi)}° <span className="font-normal">/ {Math.round(x.lo)}°</span></b><span>{word}{x.rain ? `, ${x.rain}% rain` : ""}</span></li>;
              })}</ul> : <p className={`m-0! ${dim}`}>{soon ? "Getting the forecast…" : `The forecast opens ${new Date(at - 15 * 864e5).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" })}.`}</p>}
              {d.drive ? <div>{leave && <b className="block text-[1.15em]">Leave the shop by {clockTime(leave)}</b>}
                <span>{mins(d.drive.secs)} drive, {Math.round(d.drive.meters / 1609.34)} miles{d.city ? `, to ${d.city}` : ""}</span><span className={dim}> without traffic{leave && early ? `, to be there ${early} min early` : ""}</span></div>
                : d.shop ? !d.stale && d.q !== d.from?.trim().replace(/\s+/g, " ").toLowerCase() && <p className={`m-0! ${dim}`}>Couldn&apos;t work out the drive. Check the shop&apos;s address.</p> : <p className={`m-0! ${dim}`}>{runs && team ? "Add the shop's address in this widget's settings to see the drive." : "The drive shows once the shop's address is set on the Team Dashboard."}</p>}
              {maps && !tv && <a href={maps} target="_blank" rel="noopener noreferrer" className="w-fit font-semibold text-[color:var(--p-accent)]!">Directions with traffic ↗</a>}
            </>
          )}
        {d.found && <p className={`m-0! mt-auto text-[0.8em] ${dim}`}>Weather by <a className="text-inherit!" href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a>. Drive from © <a className="text-inherit!" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> data (<a className="text-inherit!" href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener noreferrer">fix the map</a>).</p>}
      </div>
    );
  }}</Gate>;
}

export const usesLive = (i: Item) => i.type === "match" || i.type === "batteries";
