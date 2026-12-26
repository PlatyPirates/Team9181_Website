"use client";
import Link from "next/link";
import { rpc } from "@/lib/inventory-client";
import { useState, useSyncExternalStore } from "react";
import { OUR_TEAM, STATIONS, matchName, stationName, type Match } from "@/lib/scouting";
import { btnCta, btnGhost, btnSmall, card, inputBase, muted } from "@/app/portal/inventory/_components/ui";
import { MatchDay } from "@/components/scouting/MatchDay";
import { Page, useLoad, useScouting } from "./shell";

export interface EventData { teams: [number, string | null][]; matches: Match[]; coverage: Record<string, string[]>; pits: number[] }

export function Overview() {
  const { boot, can } = useScouting();
  const ev = boot.events.find((e) => e.active);
  const { data, err } = useLoad<EventData | null>(ev?.id ?? "", () => (ev ? rpc<EventData>("sct_event", { p_event: ev.id }) : Promise.resolve(null)));
  const pack = boot.packs.find((p) => p.id === ev?.pack);
  const todo: [boolean, string, string][] = [
    [boot.packs.some((p) => p.version > 0), "Make a season pack and publish it", "packs"], [!!ev, "Add the event", "event"],
    [!!pack?.version, "Give the event a published season pack", "event"], [!!ev?.matches, "Paste in the match schedule", "event"], [!!boot.devices?.some((d) => d.paired), "Pair the team tablets", "tablets"],
  ];
  const seen = data ? data.matches.reduce((n, [k]) => n + (data.coverage[k]?.length ?? 0), 0) : 0;
  const started = data?.matches.filter(([k]) => data.coverage[k]?.length) ?? [];
  const holes = started.flatMap(([k, t]) => STATIONS.map((s, i) => ({ k, s, team: t[i]! })).filter((x) => !data!.coverage[k]!.includes(x.s)));
  return (
    <Page title={ev?.name ?? "Scouting"} sub={ev ? [ev.starts && new Date(`${ev.starts}T12:00`).toLocaleDateString("en-US", { month: "long", day: "numeric" }), pack && `${pack.name}, version ${pack.version}`].filter(Boolean).join(" · ") : "No event is set up yet."}
      actions={<><Link href="/pit" className={btnGhost}>Pit screen</Link><a href="/scout" className={btnCta}>Start scouting</a></>}>
      {can("packs") && can("manage_event") && todo.some(([ok]) => !ok) && (
        <div className={`${card} mb-5 p-4`}><h2 className="mb-2 font-display text-lg font-bold text-[color:var(--p-text)]">Before the event</h2>
          <ul className="grid list-none gap-1 p-0">{todo.map(([ok, t, to]) => <li key={t}>{ok ? "✓ " : "○ "}{ok ? <span className={muted}>{t}</span> : <Link href={`/portal/scouting/${to}`}>{t}</Link>}</li>)}</ul>
        </div>
      )}
      {ev && <MatchDay key={ev.id} className="mb-5" />}
      {err && <p role="alert" className="text-[color:var(--p-error-text)]">{err}</p>}
      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {([[`${started.length} of ${data.matches.length}`, "matches started"], [seen, "robots scouted"], [holes.length, "robots missing"], [`${data.pits.length} of ${data.teams.length}`, "pits visited"]] as const).map(([n, t]) => (
              <div key={t} className={`${card} px-4 py-3`}><div className="font-display text-2xl font-bold">{n}</div><div className={`text-sm ${muted}`}>{t}</div></div>
            ))}
          </div>
          {holes.length > 0 && <p className="mt-4">Still missing: {holes.slice(0, 12).map((h) => `${matchName(h.k)} ${stationName(h.s)} (${h.team})`).join(", ")}{holes.length > 12 ? ` and ${holes.length - 12} more` : ""}</p>}
          <Matches data={data} />
        </>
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
      <h2 className="font-display text-xl font-bold text-[color:var(--p-text)]">Matches</h2>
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
