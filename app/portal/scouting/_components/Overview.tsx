"use client";
import Link from "next/link";
import { rpc } from "@/lib/inventory-client";
import { STATIONS, matchName, stationName, type Match } from "@/lib/scouting";
import { btnCta, card, muted } from "@/app/portal/inventory/_components/ui";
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
      actions={<a href="/scout" className={btnCta}>Start scouting</a>}>
      {can("packs") && can("manage_event") && todo.some(([ok]) => !ok) && (
        <div className={`${card} mb-5 p-4`}><h2 className="mb-2 font-display text-lg font-bold text-[color:var(--p-text)]">Before the event</h2>
          <ul className="grid list-none gap-1 p-0">{todo.map(([ok, t, to]) => <li key={t}>{ok ? "✓ " : "○ "}{ok ? <span className={muted}>{t}</span> : <Link href={`/portal/scouting/${to}`}>{t}</Link>}</li>)}</ul>
        </div>
      )}
      {err && <p role="alert" className="text-[color:var(--p-error-text)]">{err}</p>}
      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {([[`${started.length} of ${data.matches.length}`, "matches started"], [seen, "robots scouted"], [holes.length, "robots missing"], [`${data.pits.length} of ${data.teams.length}`, "pits visited"]] as const).map(([n, t]) => (
              <div key={t} className={`${card} px-4 py-3`}><div className="font-display text-2xl font-bold">{n}</div><div className={`text-sm ${muted}`}>{t}</div></div>
            ))}
          </div>
          {holes.length > 0 && <p className="mt-4">Still missing: {holes.slice(0, 12).map((h) => `${matchName(h.k)} ${stationName(h.s)} (${h.team})`).join(", ")}{holes.length > 12 ? ` and ${holes.length - 12} more` : ""}</p>}
          <h2 className="mt-6 font-display text-xl font-bold text-[color:var(--p-text)]">Matches</h2>
          {!data.matches.length && <p className={muted}>The schedule isn&apos;t in yet.</p>}
          <ul className="grid list-none grid-cols-1 gap-2 p-0 md:grid-cols-2">
            {data.matches.map(([k, teams, time]) => (
              <li key={k} className={`${card} p-3`}>
                <div className="flex justify-between gap-2"><b>{matchName(k)}</b><span className={`text-sm ${muted}`}>{time}</span></div>
                <div className="mt-2 grid grid-cols-6 gap-1 text-center font-mono text-[0.72rem] font-semibold">
                  {STATIONS.map((s, i) => {
                    const ok = data.coverage[k]?.includes(s);
                    return <span key={s} title={`${stationName(s)}: ${ok ? "scouted" : "not scouted"}`} className={`truncate rounded border-2 py-0.5 ${s[0] === "r" ? "border-[#b91c1c]" : "border-[#1d4ed8]"} ${ok ? (s[0] === "r" ? "bg-[#b91c1c] text-white" : "bg-[#1d4ed8] text-white") : ""}`}>{teams[i]}</span>;
                  })}
                </div>
              </li>
            ))}
          </ul>
          {data.matches.length > 0 && <p className={`mt-2 text-sm ${muted}`}>A filled box means that robot has been scouted.</p>}
        </>
      )}
    </Page>
  );
}
