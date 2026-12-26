"use client";
import Link from "next/link";
import { rpc } from "@/lib/inventory-client";
import { useState, useSyncExternalStore } from "react";
import { OUR_TEAM, STATIONS, matchName, stationName, type Match } from "@/lib/scouting";
import { btnCta, btnSmall, card, inputBase, lbl, muted } from "./ui";
import { MatchDay } from "@/components/scouting/MatchDay";
import { Page, useLoad, useScouting } from "./shell";
import { Checks } from "./Checks";

export interface EventData { teams: [number, string | null][]; matches: Match[]; coverage: Record<string, string[]>; pits: number[] }

/** The current event and how much of it has been scouted. */
function useCurrent() {
  const { boot } = useScouting();
  const ev = boot.events.find((e) => e.active);
  const { data, err } = useLoad<EventData | null>(ev?.id ?? "", () => (ev ? rpc<EventData>("sct_event", { p_event: ev.id }) : Promise.resolve(null)));
  const pack = boot.packs.find((p) => p.id === ev?.pack);
  const started = data?.matches.filter(([k]) => data.coverage[k]?.length) ?? [];
  const seen = started.reduce((n, [k]) => n + data!.coverage[k]!.length, 0);
  /** Matches someone started scouting, with the robots nobody has. */
  const holes = started.map(([k, t]) => ({ k, robots: STATIONS.map((s, i) => ({ s, team: t[i]! })).filter((x) => !data!.coverage[k]!.includes(x.s)) })).filter((x) => x.robots.length);
  const sub = ev ? [ev.name, ev.starts && new Date(`${ev.starts}T12:00`).toLocaleDateString("en-US", { month: "long", day: "numeric" }), pack && `${pack.name}, version ${pack.version}`].filter(Boolean).join(" · ") : "No event is set up yet.";
  return { ev, data, err, pack, started, seen, holes, missing: holes.reduce((n, h) => n + h.robots.length, 0), sub };
}

export function Overview({ scan = false }: { scan?: boolean }) {
  const { boot, can } = useScouting();
  const { ev, data, err, pack, started, seen, missing, sub } = useCurrent();
  const todo: [boolean, string, string][] = [
    [boot.packs.some((p) => p.version > 0), "Make a season pack and publish it", "packs"], [!!ev, "Add the event", "event"],
    [!!pack?.version, "Give the event a published season pack", "event"], [!!ev?.matches, "Paste in the match schedule", "event"], [!!boot.devices?.some((d) => d.paired), "Pair the team tablets", "tablets"],
  ];
  return (
    <Page title="Match day" sub={sub} actions={<a href="/scout" className={btnCta}>Start scouting</a>}>
      <div className="grid grid-cols-1 gap-[22px] lg:grid-cols-[minmax(0,1fr)_330px]">
        <div className="min-w-0">
          {ev && <MatchDay key={ev.id} manage={can("manage_event")} scan={scan} />}
          {err && <p role="alert" className="text-[color:var(--p-error-text)]">{err}</p>}
          {data && <Matches data={data} />}
          {!ev && <p className={`${card} p-4 text-sm text-[color:var(--t-muted)]`}>Once an event is set up, our matches and queue times show here.{can("manage_event") && <> At the event already? <Link href="/portal/scouting/event?scan=1" className="font-semibold underline">Set it up with the Nexus QR code</Link>.</>}</p>}
        </div>
        <aside className="grid content-start gap-3.5">
          {can("packs") && can("manage_event") && todo.some(([ok]) => !ok) && (
            <section className={`${card} p-[18px]`}><h2 className={`mb-2 font-body ${lbl}`}>Before the event</h2>
              <ul className="m-0 grid list-none gap-1.5 p-0 text-sm">{todo.map(([ok, t, to]) => <li key={t}>{ok ? "✓ " : "○ "}{ok ? <span className={muted}>{t}</span> : <Link href={`/portal/scouting/${to}`}>{t}</Link>}</li>)}</ul>
            </section>
          )}
          {data && (
            <section className={`${card} p-[18px]`}>
              <h2 className={`font-body ${lbl}`}>Scouting so far</h2>
              <Numbers list={[[seen, "robots"], [missing, "missing"], [data.pits.length, "pits"]]} />
              <p className="mb-0 mt-2 text-xs text-[color:var(--t-muted)]">{started.length} of {data.matches.length} matches started. <Link href="/portal/scouting/progress" className="font-semibold">See what&apos;s missing →</Link></p>
            </section>
          )}
        </aside>
      </div>
    </Page>
  );
}

const Numbers = ({ list }: { list: [number | string, string][] }) => (
  <div className="mt-2.5 grid auto-cols-fr grid-flow-col text-center">
    {list.map(([n, t]) => <div key={t}><div className={`font-display text-[28px] font-extrabold leading-tight ${t === "missing" && n ? "text-[color:var(--t-late)]" : "text-[color:var(--t-title)]"}`}>{n}</div><div className="text-xs text-[color:var(--t-muted)]">{t}</div></div>)}
  </div>
);

/** What still needs a scout: robots missed in matches, and pits nobody has visited. */
export function ProgressPage() {
  const { can } = useScouting();
  const { ev, data, err, started, seen, holes, missing, sub } = useCurrent();
  const pits = data?.teams.filter(([n]) => n !== OUR_TEAM && !data.pits.includes(n)) ?? [];
  const team = (n: number, extra = "") => {
    const cls = `rounded-md border-2 px-2 py-0.5 font-mono text-xs font-semibold text-[color:var(--p-text)]! no-underline ${extra || "border-[color:var(--p-border-strong)]"}`;
    return can("see_data") ? <Link href={`/portal/scouting/teams/${n}`} className={cls}>{n}</Link> : <span className={cls}>{n}</span>;
  };
  return (
    <Page title="Scouting" sub={sub} actions={<a href="/scout" className={btnCta}>Start scouting</a>}>
      {err && <p role="alert" className="text-[color:var(--p-error-text)]">{err}</p>}
      {!ev && <p className={`${card} p-4 text-sm text-[color:var(--t-muted)]`}>Once an event is set up, this shows what still needs a scout.</p>}
      {data && (
        <div className="grid grid-cols-1 gap-[22px] lg:grid-cols-[minmax(0,1fr)_330px]">
          <div className="min-w-0">
            <h2 className={`mb-1.5 font-body ${lbl}`}>Robots missed in matches</h2>
            {holes.length ? (
              <ul className={`${card} m-0 list-none p-0`}>{holes.map(({ k, robots }) => (
                <li key={k} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[color:var(--t-row-line)] px-3.5 py-2.5 last:border-b-0">
                  <b className="w-24 shrink-0">{matchName(k)}</b><span className="flex flex-wrap gap-1.5">{robots.map(({ s, team: n }) => <span key={s} title={stationName(s)}>{team(n, s[0] === "r" ? "border-[#b91c1c]" : "border-[#1d4ed8]")}</span>)}</span>
                </li>
              ))}</ul>
            ) : <p className={`${card} p-4 text-sm text-[color:var(--t-muted)]`}>{started.length ? "Every robot was scouted in every match you started." : "No matches have been scouted yet."}</p>}
            <h2 className={`mb-1.5 mt-5 font-body ${lbl}`}>Pits to visit</h2>
            <div className={`${card} p-4`}>{pits.length ? <span className="flex flex-wrap gap-1.5">{pits.map(([n]) => <span key={n}>{team(n)}</span>)}</span> : <span className="text-sm text-[color:var(--t-muted)]">{data.teams.length ? "Every pit has been visited." : "The team list isn't in yet."}</span>}</div>
            {ev && can("see_data") && can("manage_event") && <Checks event={ev.id} />}
          </div>
          <aside className="grid content-start gap-3.5">
            <section className={`${card} p-[18px]`}><h2 className={`font-body ${lbl}`}>Matches</h2><Numbers list={[[started.length, "started"], [seen, "robots"], [missing, "missing"]]} /></section>
            <section className={`${card} p-[18px]`}><h2 className={`font-body ${lbl}`}>Pits</h2><Numbers list={[[data.pits.length, "visited"], [pits.length, "to visit"]]} /></section>
          </aside>
        </div>
      )}
    </Page>
  );
}

// Whether our own team stays highlighted. Remembered on this device.
const OURS = "sct-highlight-us";
const oursChanged = (f: () => void) => { window.addEventListener(OURS, f); return () => window.removeEventListener(OURS, f); };
const readOurs = () => { try { return localStorage.getItem(OURS) !== "off"; } catch { return true; } };
const putOurs = (on: boolean) => { try { localStorage.setItem(OURS, on ? "on" : "off"); } catch { /* private window */ } window.dispatchEvent(new Event(OURS)); };

function Matches({ data }: { data: EventData }) {
  const [find, setFind] = useState("");
  const ours = useSyncExternalStore(oursChanged, readOurs, () => true);
  // Numbers match from the start, so results narrow while typing. Names work too. Several teams: a match with any of them.
  const words = find.toLowerCase().split(/[,\s]+/).filter(Boolean);
  const numbers = words.length > 0 && words.every((w) => /^\d+$/.test(w));
  const name = find.trim().toLowerCase();
  const exact = new Set(data.teams.map(([n]) => String(n)));
  const hits = new Set(!name ? [] : [...new Set([...data.teams.map(([n]) => n), ...data.matches.flatMap(([, t]) => t)])].filter((n) => (numbers
    ? words.some((w) => (exact.has(w) ? String(n) === w : String(n).startsWith(w)))
    : data.teams.some(([t, nm]) => t === n && nm?.toLowerCase().includes(name)))));
  const list = name ? data.matches.filter(([, t]) => t.some((n) => hits.has(n))) : data.matches;
  const onlyUs = find.trim() === String(OUR_TEAM);
  const { can } = useScouting();
  const see = can("see_data");
  return (
    <section className="mt-6">
      <h2 className={`mb-2 font-body ${lbl}`}>All matches</h2>
      {!data.matches.length ? <p className={muted}>The schedule isn&apos;t in yet.</p> : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <input type="search" aria-label="Find a team" placeholder="Team number or name" className={`${inputBase} w-full sm:w-64`} value={find} onChange={(e) => setFind(e.target.value)} />
            <button type="button" className={btnSmall} aria-pressed={onlyUs} onClick={() => setFind(onlyUs ? "" : String(OUR_TEAM))}>{onlyUs ? "Show all matches" : "Only our matches"}</button>
            <label className="flex min-h-10 cursor-pointer select-none items-center gap-2.5 text-sm font-semibold">
              <input type="checkbox" role="switch" className="peer sr-only" checked={ours} onChange={(e) => putOurs(e.target.checked)} />
              <span aria-hidden className="relative h-6 w-11 shrink-0 rounded-full border border-[color:var(--p-border-strong)] bg-transparent transition-colors after:absolute after:left-[3px] after:top-[3px] after:size-4 after:rounded-full after:bg-[color:var(--p-text-muted)] after:transition-transform after:content-[''] peer-checked:border-[color:var(--p-cta-bg)] peer-checked:bg-[color:var(--p-cta-bg)] peer-checked:after:translate-x-5 peer-checked:after:bg-[color:var(--p-cta-text)] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[color:var(--p-accent)] motion-reduce:transition-none" />
              Keep {OUR_TEAM} highlighted
            </label>
          </div>
          {name && <p role="status" className={`mb-2 text-sm ${muted}`}>{list.length} of {data.matches.length} matches</p>}
          <ul className="grid list-none grid-cols-1 gap-2 p-0 md:grid-cols-2">
            {list.map(([k, teams, time]) => {
              const us = ours ? teams.indexOf(OUR_TEAM) : -1;
              return (
                <li key={k} className={`${card} p-3 ${us >= 0 ? "!border-[#c9a24b] ring-1 ring-[#c9a24b]" : ""}`}>
                  <div className="flex flex-wrap items-center justify-between gap-x-2">
                    <span className="flex items-center gap-2"><b className="whitespace-nowrap">{matchName(k)}</b>{us >= 0 && <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold text-white ${us < 3 ? "bg-[#b91c1c]" : "bg-[#1d4ed8]"}`}>We&apos;re {us < 3 ? "red" : "blue"}</span>}</span>
                    <span className={`text-sm ${muted}`}>{time}</span>
                  </div>
                  <div className="mt-2 grid grid-cols-6 gap-1.5 text-center font-mono text-[0.72rem] font-semibold">
                    {STATIONS.map((s, i) => {
                      const ok = data.coverage[k]?.includes(s), red = s[0] === "r", team = teams[i]!;
                      const mark = i === us ? "outline-2 outline-offset-1 outline-[#c9a24b]" : hits.has(team) ? "outline-2 outline-offset-1 outline-[color:var(--p-text)]" : "";
                      const look = { title: `${stationName(s)}: ${ok ? "scouted" : "not scouted"}`, className: `rounded border-2 py-0.5 no-underline ${red ? "border-[#b91c1c]" : "border-[#1d4ed8]"} ${ok ? (red ? "bg-[#b91c1c] text-white" : "bg-[#1d4ed8] text-white") : "text-[color:var(--p-text)]"} ${mark}` };
                      return see ? <Link key={s} href={`/portal/scouting/teams/${team}`} {...look}>{team}</Link> : <span key={s} {...look}>{team}</span>;
                    })}
                  </div>
                </li>
              );
            })}
          </ul>
          {name && !list.length && <p className={muted}>No matches for “{find.trim()}”.</p>}
          <p className={`mt-2 text-sm ${muted}`}>A filled box means that robot has been scouted.{see ? " Tap a number to open that team." : ""}{ours ? ` Gold is us.` : ""}</p>
        </>
      )}
    </section>
  );
}
