"use client";
// The event so far, in graphs. The eight extra ones stay folded away until someone wants them.
import { useMemo, useState, useSyncExternalStore } from "react";
import { allQuestions, matchName, matchSort, OUR_TEAM } from "@/lib/scouting";
import { bonusName, eventSums, type EventSums, type TeamSum } from "@/lib/scouting-metrics";
import { box } from "@/components/portal/look";
import { inputBase } from "@/app/portal/inventory/_components/ui";
import { Bars, Card, n1, Nothing, pct, quiet, Rows, TeamRow, ticks, TipProvider, useFew, useTip } from "./charts";
import { useDesk } from "./strategy";

const C = ["var(--c-1)", "var(--c-2)", "var(--c-3)", "var(--c-4)"], BAR = "var(--c-bar)", DIM = "var(--c-dim)";
const short = (k: string) => matchName(k).replace("Match ", "M").replace("Playoff ", "P").replace("Final ", "F").replace("Practice ", "Pr");
const nth = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
const matches = (n: number) => `${n} ${n === 1 ? "match" : "matches"}`;
const by = (f: (t: TeamSum) => number) => (a: TeamSum, b: TeamSum) => f(b) - f(a) || a.team - b.team;

// Open or closed is remembered on this device.
const MORE = "sct-more-graphs";
const moreChanged = (f: () => void) => { window.addEventListener(MORE, f); return () => window.removeEventListener(MORE, f); };
const readMore = () => { try { return localStorage.getItem(MORE) === "on"; } catch { return false; } };
const putMore = (on: boolean) => { try { localStorage.setItem(MORE, on ? "on" : "off"); } catch { /* private window */ } window.dispatchEvent(new Event(MORE)); };

interface P { e: EventSums; got: TeamSum[]; team: number; pick: (t: number) => void }

export function Dashboard() {
  const { s, sums } = useDesk();
  const [team, setTeam] = useState(OUR_TEAM);
  const [recent, setRecent] = useState(0);
  const e = useMemo(() => (recent ? eventSums(s, recent) : sums), [s, sums, recent]);
  const more = useSyncExternalStore(moreChanged, readMore, () => false);
  const got = e.teams.filter((t) => t.n), p: P = { e, got, team, pick: setTeam };
  const official = sums.checks.filter((c) => !c.typed), gap = official.length ? official.reduce((n, c) => n + Math.abs(c.ours - c.official), 0) / Math.max(1, official.reduce((n, c) => n + c.official, 0)) : null;
  const next = s.matches.find((m) => m.teams.includes(OUR_TEAM) && !m.score && (!sums.last || matchSort(m.key, sums.last) > 0));
  const flip = (on: boolean, top?: boolean) => { putMore(on); if (!on && !top) document.getElementById("more-graphs")?.scrollIntoView({ block: "start" }); };
  return (
    <TipProvider>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm font-semibold">Team <select className={inputBase} value={team} onChange={(x) => setTeam(Number(x.target.value))}>{[...new Set([OUR_TEAM, ...e.teams.map((t) => t.team)])].map((n) => <option key={n} value={n}>{n} {e.get(n).name ?? ""}</option>)}</select></label>
        <label className="flex items-center gap-2 text-sm font-semibold">Matches <select className={inputBase} value={recent} onChange={(x) => setRecent(Number(x.target.value))}><option value={0}>All</option><option value={3}>Each team&apos;s last 3</option><option value={5}>Each team&apos;s last 5</option></select></label>
        {sums.last && <span className={`text-sm ${quiet}`}>Up to {matchName(sums.last)}</span>}
      </div>
      <dl className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([[`${sums.seen} of ${sums.of}`, `robots scouted${sums.of > sums.seen ? `, ${sums.of - sums.seen} missing` : ""}`], [gap === null ? "–" : pct(gap), gap === null ? "no official scores to check against yet" : "our counts are off from the official scores"], [String(sums.twice.length), "robots scouted twice"], [next ? matchName(next.key) : "–", next ? `our next match${next.time ? `, ${next.time}` : ""}` : "no match of ours left on the schedule"]] as const).map(([v, l]) => (
          <div key={l} className={`${box} flex flex-col-reverse justify-end px-4 py-3`}><dt className={`text-sm ${quiet}`}>{l}</dt><dd className="m-0 font-display text-2xl font-extrabold text-[color:var(--t-title)]">{v}</dd></div>
        ))}
      </dl>
      {!got.length ? <Nothing>The graphs fill in once scouts send their first match.</Nothing> : (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2"><Average {...p} /><Over {...p} /><Sources {...p} /><Steady {...p} /></div>
          <div id="more-graphs" className="mt-4 scroll-mt-4">
            <button type="button" aria-expanded={more} aria-controls="more-panel" onClick={() => flip(!more, true)} className={`flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-[14px] border px-4 py-3.5 text-left ${more ? "border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]!" : "portal-surface border-[color:var(--p-accent)] bg-[color:var(--p-surface)] text-[color:var(--p-text)]!"}`}>
              <span className="flex flex-wrap items-baseline gap-x-3"><b className="font-display text-lg">Additional Metrics</b><span className="text-sm opacity-85">Defense, climb, reliability, auto and 4 more</span></span><b>{more ? "Close ▴" : "Open ▾"}</b>
            </button>
            {more && (
              <div id="more-panel">
                <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2"><Defense {...p} /><Climb {...p} /><Reliability {...p} /><AutoWorks {...p} /><Accuracy {...p} /><TimeUse {...p} /><Gems {...p} /><Bonus {...p} /></div>
                <button type="button" onClick={() => flip(false)} className={`${box} mt-4 w-full py-3 text-center font-bold`}>Close Additional Metrics ▴</button>
              </div>
            )}
          </div>
        </>
      )}
    </TipProvider>
  );
}

// ---------------------------------------------------------------- the first four
function Average({ got, team, pick }: P) {
  const list = [...got].sort(by((t) => t.total)), max = Math.max(1, ...list.map((t) => t.total)), { rows, more } = useFew(list, [OUR_TEAM, team]);
  return (
    <Card title="Average points per match" legend={[[C[0]!, "Auto"], [C[1]!, "Teleop"], [C[2]!, "Endgame"]]} table={{ heads: ["Team", "Auto", "Teleop", "Endgame", "Total", "Matches"], rows: list.map((t) => [t.team, n1(t.auto), n1(t.teleop), n1(t.end), n1(t.total), t.n]) }}>
      <Rows>{rows.map((t) => <TeamRow key={t.team} team={t.team} picked={t.team === team} onPick={pick} end={<b>{Math.round(t.total)}</b>}><Bars max={max} parts={[[t.auto, C[0]!], [t.teleop, C[1]!], [t.end, C[2]!]]} tip={`${t.team}: ${n1(t.total)} points a match. Auto ${n1(t.auto)}, teleop ${n1(t.teleop)}, endgame ${n1(t.end)}, from ${matches(t.n)}.`} /></TeamRow>)}</Rows>{more}
    </Card>
  );
}

function Over({ e, team }: P) {
  const t = e.get(team), tip = useTip(), W = 520, H = 250, L = 34, R = 92, T = 14, B = 30;
  // The event's average up to each of this team's matches.
  const line = t.lines.map((l) => { const upTo = e.teams.flatMap((x) => x.lines).filter((x) => matchSort(x.key, l.key) <= 0); return { l, event: upTo.reduce((n, x) => n + x.total, 0) / upTo.length }; });
  const steps = ticks(Math.max(1, ...line.flatMap((x) => [x.l.total, x.event]))), top = steps.at(-1)!;
  const x = (i: number) => L + (line.length < 2 ? (W - L - R) / 2 : (i * (W - L - R)) / (line.length - 1)), y = (v: number) => T + (1 - v / top) * (H - T - B);
  const every = Math.ceil(line.length / 9), last = line.at(-1);
  let [ya, yb] = last ? [y(last.l.total), y(last.event)] : [0, 0];
  if (Math.abs(ya - yb) < 18) { const mid = (ya + yb) / 2, up = ya <= yb ? -9 : 9; [ya, yb] = [mid + up, mid - up]; }
  return (
    <Card title="Points over the event" sub={`${team} in each match, against the event average`} table={{ heads: ["Match", String(team), "Event average"], rows: line.map((q) => [matchName(q.l.key), n1(q.l.total), n1(q.event)]) }}>
      {!line.length ? <Nothing>{team} hasn&apos;t been scouted in a match yet.</Nothing> : (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Points of ${team} in each match`} fill="currentColor" fontSize="13">
          {steps.map((v) => <g key={v}><path d={`M${L} ${y(v)}H${W - R}`} stroke="var(--p-border)" /><text x={L - 7} y={y(v) + 4} textAnchor="end" className={quiet}>{v}</text></g>)}
          <polyline points={line.map((q, i) => `${x(i)},${y(q.event)}`).join(" ")} fill="none" stroke={DIM} strokeWidth="2" />
          <polyline points={line.map((q, i) => `${x(i)},${y(q.l.total)}`).join(" ")} fill="none" stroke={BAR} strokeWidth="2.5" strokeLinejoin="round" />
          {line.map((q, i) => (
            <g key={q.l.key}>
              <circle cx={x(i)} cy={y(q.l.total)} r="5" fill={BAR} stroke="var(--p-surface)" strokeWidth="2" />
              {(line.length - 1 - i) % every === 0 && <text x={x(i)} y={H - 8} textAnchor="middle" className={quiet}>{short(q.l.key)}</text>}
              <rect x={x(i) - 14} y={T} width="28" height={H - T - B} fill="transparent" tabIndex={0} role="img" aria-label={`${matchName(q.l.key)}: ${n1(q.l.total)}`} {...tip(`${matchName(q.l.key)}: ${n1(q.l.total)} points. Event average so far ${n1(q.event)}.${q.l.trouble.length ? ` ${q.l.trouble.join(", ")}.` : ""}`)} />
            </g>
          ))}
          <text x={x(line.length - 1) + 12} y={ya + 4} fontWeight="700">{team}: {Math.round(last!.l.total)}</text><text x={x(line.length - 1) + 12} y={yb + 4}>Event: {Math.round(last!.event)}</text>
        </svg>
      )}
    </Card>
  );
}

function Sources({ e, team }: P) {
  const { s } = useDesk(), tip = useTip(), t = e.get(team);
  const qs = (s.pack ? allQuestions(s.pack) : []).filter((q) => (t.by[q.id] ?? 0) > 0 || (e.average.by[q.id] ?? 0) > 0);
  const rows = qs.map((q) => ({ q, us: t.by[q.id] ?? 0, all: e.average.by[q.id] ?? 0 })), max = Math.max(1, ...rows.flatMap((r) => [r.us, r.all]));
  return (
    <Card title={`Where ${team}'s points come from`} sub={`Bars are ${team}. The dark lines are the event average.`} table={{ heads: ["", String(team), "Event average"], rows: rows.map((r) => [r.q.label, n1(r.us), n1(r.all)]) }}>
      {!t.n || !rows.length ? <Nothing>{t.n ? "The season pack has no questions worth points." : `${team} hasn't been scouted in a match yet.`}</Nothing> : (
        <ul className="m-0 grid h-60 list-none grid-flow-col gap-2 p-0 sm:gap-4" style={{ gridAutoColumns: "minmax(0,1fr)" }}>
          {rows.map(({ q, us, all }) => (
            <li key={q.id} className="flex min-w-0 flex-col" tabIndex={0} aria-label={`${q.label}: ${n1(us)}, event average ${n1(all)}`} {...tip(`${q.label}: ${n1(us)} points a match. Event average ${n1(all)}.`)}>
              <span className="relative mx-auto w-full max-w-14 flex-1 border-b border-[color:var(--p-border-strong)]">
                <span className="absolute inset-x-1.5 bottom-0 rounded-t-[4px] bg-[color:var(--c-bar)]" style={{ height: `${(us / max) * 86}%` }} />
                <span className="absolute inset-x-0 h-[3px] bg-[color:var(--p-text)]" style={{ bottom: `${(all / max) * 86}%` }} />
                <span className="absolute inset-x-0 text-center text-sm font-bold" style={{ bottom: `calc(${(Math.max(us, all) / max) * 86}% + 5px)` }}>{Math.round(us)}</span>
              </span>
              <span className={`mt-1 line-clamp-3 min-h-[3.2em] break-words text-center text-xs leading-tight ${quiet}`}>{q.label}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Steady({ got, team, pick }: P) {
  const list = got.filter((t) => t.n > 1).sort((a, b) => a.sd / Math.max(1, a.total) - b.sd / Math.max(1, b.total)), steps = ticks(Math.max(1, ...list.map((t) => t.high))), top = steps.at(-1)!, { rows, more } = useFew(list, [OUR_TEAM, team]), tip = useTip();
  return (
    <Card title="How steady is each team?" sub="Lowest to highest match. The dot is the average. Steadiest first." table={{ heads: ["Team", "Lowest", "Average", "Highest"], rows: list.map((t) => [t.team, n1(t.low), n1(t.total), n1(t.high)]) }}>
      {!list.length ? <Nothing>This needs teams with at least two scouted matches.</Nothing> : <>
        <Rows>{rows.map((t) => {
          const us = t.team === team, c = us ? BAR : DIM, at = (v: number) => `${(100 * v) / top}%`;
          return (
            <TeamRow key={t.team} team={t.team} picked={us} onPick={pick} end={<span className="inline-block w-7 font-semibold">{Math.round(t.total)}</span>}>
              <span tabIndex={0} role="img" aria-label={`${t.team}: ${n1(t.low)} to ${n1(t.high)}, average ${n1(t.total)}`} {...tip(`${t.team}: ${n1(t.low)} to ${n1(t.high)} points, average ${n1(t.total)}, from ${matches(t.n)}.`)} className="relative mx-2 h-[18px] w-full">
                <span className="absolute top-[6px] h-[6px] rounded-full opacity-45" style={{ left: at(t.low), width: at(t.high - t.low), background: c }} /><span className="absolute top-[2px] size-[14px] -translate-x-1/2 rounded-full border-2 border-[color:var(--p-surface)]" style={{ left: at(t.total), background: c }} />
              </span>
            </TeamRow>
          );
        })}</Rows>
        <div aria-hidden className={`ml-[70px] mr-[52px] mt-1 flex justify-between text-xs ${quiet}`}>{steps.map((v) => <span key={v} className="w-0 whitespace-nowrap"><span className="inline-block -translate-x-1/2">{v}</span></span>)}</div>{more}</>}
    </Card>
  );
}

// ---------------------------------------------------------------- additional metrics
function Defense({ got, team, pick }: P) {
  const list = got.filter((t) => t.defense.matches).sort(by((t) => t.defense.held ?? -999)), max = Math.max(1, ...list.map((t) => t.defense.held ?? 0)), { rows, more } = useFew(list);
  return (
    <Card title="Defense" sub="How many points a match the robots it defended fell short of their usual. Early means only 1 or 2 matches." table={{ heads: ["Team", "Held back", "Fouls cost", "Seconds defending", "Matches"], rows: list.map((t) => [t.team, t.defense.held === null ? "–" : n1(t.defense.held), n1(t.defense.fouls), Math.round(t.defense.seconds), t.defense.matches]) }}>
      {!list.length ? <Nothing>Nobody has been seen defending for 10 seconds or more yet.</Nothing> : <><Rows>{rows.map((t) => (
        <TeamRow key={t.team} team={t.team} picked={t.team === team} onPick={pick} end={<span className="inline-block w-36 text-left sm:w-44"><b>{t.defense.held === null ? "?" : Math.round(t.defense.held)}</b> <span className={quiet}>fouls cost {Math.round(t.defense.fouls)} · {t.defense.matches <= 2 ? "early" : matches(t.defense.matches)}</span></span>}>
          <span className={`mr-2 w-full ${t.defense.matches <= 2 ? "opacity-55" : ""}`}><Bars max={max} parts={[[Math.max(0, t.defense.held ?? 0), BAR]]} tip={t.defense.held === null ? `${t.team} defended in ${matches(t.defense.matches)}, but we don't know what those robots usually score.` : `${t.team}: the robots it defended scored ${n1(Math.abs(t.defense.held))} points ${t.defense.held < 0 ? "more" : "fewer"} than usual. Fouls gave away ${n1(t.defense.fouls)} a match.`} /></span>
        </TeamRow>))}</Rows>{more}</>}
    </Card>
  );
}

function Climb({ got, team, pick }: P) {
  const { s } = useDesk(), levels = (s.pack?.match.end ?? []).filter((q) => q.type === "one").flatMap((q) => q.options ?? []).filter((o) => o.points).sort((a, b) => a.points! - b.points!).slice(-4);
  const list = got.filter((t) => t.climbs.tried).sort(by((t) => t.climbs.good / t.climbs.tried + t.climbPoints / 1e4)), { rows, more } = useFew(list);
  // One color, darker for higher levels.
  const shade = (i: number) => `color-mix(in oklab, var(--c-bar) ${Math.round(35 + (65 * (i + 1)) / Math.max(1, levels.length))}%, var(--p-surface))`;
  return (
    <Card title="Climb success" sub="Of the matches it tried to climb" legend={[...levels.map((o, i) => [shade(i), o.label] as [string, string]), ["var(--c-track)", "Failed"]]} table={{ heads: ["Team", ...levels.map((o) => o.label), "Tried"], rows: list.map((t) => [t.team, ...levels.map((o) => t.climbs.levels[o.label] ?? 0), t.climbs.tried]) }}>
      {!list.length ? <Nothing>No climbs have been recorded yet.</Nothing> : <><Rows>{rows.map((t) => <TeamRow key={t.team} team={t.team} picked={t.team === team} onPick={pick} end={<span className="inline-block w-20"><b>{pct(t.climbs.good / t.climbs.tried)}</b> <span className={quiet}>of {t.climbs.tried}</span></span>}><Bars track max={t.climbs.tried} parts={levels.map((o, i) => [t.climbs.levels[o.label] ?? 0, shade(i)])} tip={`${t.team} climbed in ${t.climbs.good} of the ${matches(t.climbs.tried)} it tried${t.climbs.good ? `: ${levels.filter((o) => t.climbs.levels[o.label]).map((o) => `${o.label} ×${t.climbs.levels[o.label]}`).join(", ")}` : ""}.`} /></TeamRow>)}</Rows>{more}</>}
    </Card>
  );
}

function Reliability({ got, team, pick }: P) {
  const tip = useTip(), list = [...got].sort((a, b) => b.clean / b.n - a.clean / a.n || b.n - a.n), { rows, more } = useFew(list);
  return (
    <Card title="Reliability" sub="Each square is one match, oldest first. ! is trouble, ? didn't show up." table={{ heads: ["Team", "Matches", "With trouble", "What"], rows: list.map((t) => [t.team, t.n, t.n - t.clean, [...new Set(t.lines.flatMap((l) => l.trouble))].join(", ")]) }}>
      <Rows>{rows.map((t) => <TeamRow key={t.team} team={t.team} picked={t.team === team} onPick={pick} end={<span className={quiet}>{t.clean} of {t.n} fine</span>}>
        <span className="mr-2 flex min-w-0 flex-wrap gap-[3px]">{t.lines.map((l) => { const say = `${t.team}, ${matchName(l.key)}: ${l.trouble.join(", ") || "no trouble"}`; return <span key={l.key} tabIndex={0} role="img" aria-label={say} {...tip(say)} className={`grid size-[18px] place-items-center rounded-[4px] text-xs font-bold ${l.absent ? "border border-dashed border-[color:var(--p-text)]" : l.trouble.length ? "bg-[#b91c1c] text-white" : "bg-[color:var(--c-track)]"}`}>{l.absent ? "?" : l.trouble.length ? "!" : ""}</span>; })}</span>
      </TeamRow>)}</Rows>{more}
    </Card>
  );
}

function AutoWorks({ got, team, pick }: P) {
  const list = [...got].sort(by((t) => t.autoGood / t.n + t.auto / 1e4)), { rows, more } = useFew(list);
  return (
    <Card title="Auto success" sub="How often it scores in auto, and its average points there" table={{ heads: ["Team", "Scored", "Matches", "Average points"], rows: list.map((t) => [t.team, t.autoGood, t.n, n1(t.auto)]) }}>
      <Rows>{rows.map((t) => <TeamRow key={t.team} team={t.team} picked={t.team === team} onPick={pick} end={<span className="inline-block w-28"><b>{pct(t.autoGood / t.n)}</b> <span className={quiet}>· {n1(t.auto)} points</span></span>}><Bars track max={1} parts={[[t.autoGood / t.n, BAR]]} tip={`${t.team} scored in auto in ${t.autoGood} of ${matches(t.n)}, ${n1(t.auto)} points on average.`} /></TeamRow>)}</Rows>{more}
    </Card>
  );
}

function Accuracy({ got, team, pick }: P) {
  const list = got.filter((t) => t.accuracy !== null).sort(by((t) => t.accuracy!)), { rows, more } = useFew(list);
  return (
    <Card title="Accuracy" sub="Share of shots that went in. Teams nobody saw miss aren't here." table={{ heads: ["Team", "Went in", "Shots counted"], rows: list.map((t) => [t.team, pct(t.accuracy!), Math.round(t.shots)]) }}>
      {!list.length ? <Nothing>No misses have been counted yet.</Nothing> : <><Rows>{rows.map((t) => <TeamRow key={t.team} team={t.team} picked={t.team === team} onPick={pick} end={<b className="inline-block w-10">{pct(t.accuracy!)}</b>}><Bars track max={1} parts={[[t.accuracy!, BAR]]} tip={`${t.team}: ${pct(t.accuracy!)} of ${Math.round(t.shots)} shots went in.`} /></TeamRow>)}</Rows>{more}</>}
    </Card>
  );
}

function TimeUse({ e, got, team, pick }: P) {
  const { s } = useDesk();
  const names = [...new Set([...(s.pack ? allQuestions(s.pack) : []).filter((q) => q.type === "activity").flatMap((q) => (q.options ?? []).map((o) => o.label)), ...got.flatMap((t) => Object.keys(t.time))])];
  // Four colors at most: the rest go together.
  const kinds = names.length > 4 ? [...names.slice(0, 3), "Other"] : names, all = (t: TeamSum) => Object.values(t.time).reduce((a, b) => a + b, 0);
  const part = (t: TeamSum, k: string) => (names.length > 4 && k === "Other" ? names.slice(3).reduce((n, x) => n + (t.time[x] ?? 0), 0) : t.time[k] ?? 0);
  const list = got.filter((t) => all(t) >= 5).sort(by((t) => t.total)), { rows, more } = useFew(list);
  return (
    <Card title="Time use" legend={kinds.map((k, i) => [C[i]!, k])} table={{ heads: ["Team", ...kinds.map((k) => `${k} (s)`)], rows: list.map((t) => [t.team, ...kinds.map((k) => Math.round(part(t, k)))]) }}>
      {!list.length ? <Nothing>Nobody has timed what a robot was doing yet.</Nothing> : <><Rows>{rows.map((t) => <TeamRow key={t.team} team={t.team} picked={t.team === team} onPick={pick}><Bars max={all(t)} parts={kinds.map((k, i) => [part(t, k), C[i]!])} tip={`${t.team}: ${kinds.filter((k) => part(t, k) >= 0.5).map((k) => `${k.toLowerCase()} ${pct(part(t, k) / all(t))}`).join(", ")}. ${n1(e.get(t.team).total)} points a match.`} /></TeamRow>)}</Rows>{more}</>}
    </Card>
  );
}

function Gems({ got, team, pick }: P) {
  const tip = useTip(), list = got.filter((t) => t.official.rank), W = 520, H = 270, L = 36, R = 24, T = 16, B = 34;
  const n = Math.max(2, ...list.map((t) => t.official.rank!)), steps = ticks(Math.max(1, ...list.map((t) => t.total))), top = steps.at(-1)!;
  const x = (r: number) => L + ((r - 1) / (n - 1)) * (W - L - R), y = (v: number) => T + (1 - v / top) * (H - T - B);
  // A straight line through all the teams: what a team at that rank usually scores.
  const mx = list.reduce((a, t) => a + t.official.rank!, 0) / (list.length || 1), my = list.reduce((a, t) => a + t.total, 0) / (list.length || 1), sxx = list.reduce((a, t) => a + (t.official.rank! - mx) ** 2, 0);
  const slope = sxx ? list.reduce((a, t) => a + (t.official.rank! - mx) * (t.total - my), 0) / sxx : 0, usual = (r: number) => Math.max(0, my + slope * (r - mx));
  const gems = [...list].filter((t) => t.official.rank! > n / 4 && t.total - usual(t.official.rank!) > Math.max(3, my * 0.12)).sort(by((t) => t.total - usual(t.official.rank!))).slice(0, 4);
  return (
    <Card title="Hidden gems" sub="Scoring more than their rank suggests" table={{ heads: ["Team", "Rank", "Points a match", "Usual at that rank"], rows: [...list].sort((a, b) => a.official.rank! - b.official.rank!).map((t) => [t.team, t.official.rank!, n1(t.total), n1(usual(t.official.rank!))]) }}>
      {list.length < 4 ? <Nothing>This needs the official rankings, which come in with the event code once qualification matches start.</Nothing> : (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="group" aria-label="Points a match by event rank" fill="currentColor" fontSize="13">
          {steps.map((v) => <g key={v}><path d={`M${L} ${y(v)}H${W - R}`} stroke="var(--p-border)" /><text x={L - 7} y={y(v) + 4} textAnchor="end" className={quiet}>{v}</text></g>)}
          <path d={`M${x(1)} ${y(usual(1))}L${x(n)} ${y(usual(n))}`} stroke={DIM} strokeWidth="2" strokeDasharray="5 5" />
          {list.map((t) => { const gem = gems.includes(t), us = t.team === team; return (
            <g key={t.team} className="cursor-pointer" onClick={() => pick(t.team)} tabIndex={0} role="img" aria-label={`${t.team}: rank ${t.official.rank}, ${n1(t.total)} points a match`} {...tip(`${t.team}: rank ${t.official.rank}, ${n1(t.total)} points a match. About ${Math.round(usual(t.official.rank!))} is usual at that rank.`)}>
              <circle cx={x(t.official.rank!)} cy={y(t.total)} r="13" fill="transparent" /><circle cx={x(t.official.rank!)} cy={y(t.total)} r={gem || us ? 6.5 : 4.5} fill={gem ? BAR : DIM} stroke="var(--p-surface)" strokeWidth="2" />
              {(gem || us) && <text x={x(t.official.rank!) + (x(t.official.rank!) > W - 90 ? -10 : 10)} y={y(t.total) + 4} textAnchor={x(t.official.rank!) > W - 90 ? "end" : "start"} fontWeight="700">{t.team}</text>}
            </g>); })}
          <text x={L} y={H - 8} className={quiet}>1st</text><text x={(L + W - R) / 2} y={H - 8} textAnchor="middle" className={quiet}>Event rank</text><text x={W - R} y={H - 8} textAnchor="end" className={quiet}>{nth(n)}</text>
        </svg>
      )}
    </Card>
  );
}

function Bonus({ e, team, pick }: P) {
  const keys = [...new Set(e.teams.flatMap((t) => Object.keys(t.bonus)))].slice(0, 4), rate = (t: TeamSum, k: string) => (t.bonus[k]?.of ? t.bonus[k].got / t.bonus[k].of : 0);
  const list = e.teams.filter((t) => Object.keys(t.bonus).length).sort(by((t) => keys.reduce((n, k) => n + rate(t, k), 0))), { rows, more } = useFew(list);
  return (
    <Card title="Bonus ranking points" sub="Share of its matches where the alliance earned each one" legend={keys.map((k, i) => [C[i]!, bonusName(k)])} table={{ heads: ["Team", ...keys.map(bonusName), "Matches"], rows: list.map((t) => [t.team, ...keys.map((k) => pct(rate(t, k))), t.bonus[keys[0]!]?.of ?? 0]) }}>
      {!list.length ? <Nothing>This comes from the official score of each match, once there are some.</Nothing> : <><Rows>{rows.map((t) => <TeamRow key={t.team} team={t.team} picked={t.team === team} onPick={pick} end={<span className="grid text-xs leading-[12px]">{keys.map((k) => <span key={k}>{pct(rate(t, k))}</span>)}</span>}><span className="mr-2 grid w-full gap-[2px]">{keys.map((k, i) => <Bars key={k} thin max={1} parts={[[rate(t, k), C[i]!]]} tip={`${t.team}: ${bonusName(k)} in ${t.bonus[k]?.got ?? 0} of ${matches(t.bonus[k]?.of ?? 0)}.`} />)}</span></TeamRow>)}</Rows>{more}</>}
    </Card>
  );
}
