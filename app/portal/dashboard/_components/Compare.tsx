"use client";
// Us next to every other team at the event, on any number our scouts keep. Loaded only for people who have this widget.
import { useEffect, useMemo, useRef, useState } from "react";
import { errMsg, rpc } from "@/lib/dashboard-client";
import { allQuestions, OUR_TEAM } from "@/lib/scouting";
import { eventSums, type Strategy, type TeamSum } from "@/lib/scouting-metrics";
import type { Cfg, ChartData, Item } from "@/lib/dashboard";
import Chart from "./Chart";
import { useDash } from "./ctx";
import { dim, Gate, useSource } from "./parts";

const seen = (f: (t: TeamSum) => number | null) => (t: TeamSum) => (t.n ? f(t) : null);
const METRICS: [key: string, label: string, get: (t: TeamSum) => number | null][] = [
  ["total", "Points a match", seen((t) => t.total)], ["auto", "Auto points", seen((t) => t.auto)], ["teleop", "Teleop points", seen((t) => t.teleop)], ["end", "Endgame points", seen((t) => t.end)],
  ["climb", "Climb points", seen((t) => t.climbPoints)], ["climbs", "Climbs that worked, %", seen((t) => (t.climbs.tried ? (t.climbs.good / t.climbs.tried) * 100 : null))],
  ["accuracy", "Accuracy, %", seen((t) => (t.accuracy === null ? null : t.accuracy * 100))], ["defense", "Seconds on defense", seen((t) => t.defense.seconds)], ["held", "Points held off on defense", seen((t) => t.defense.held)],
  ["clean", "Matches without trouble, %", seen((t) => (t.clean / t.n) * 100)], ["epa", "EPA, from Statbotics", (t) => t.official.epa ?? null], ["opr", "OPR, from The Blue Alliance", (t) => t.official.opr ?? null],
];
/** The whole event is a big answer, so a burst of new entries loads it once. */
const GAP = 15_000;

export default function Compare({ item, table }: { item: Item; table: boolean }) {
  const s = useSource<{ id?: string; name?: string }>("scouting_data"), { patch, team, scouted } = useDash();
  const [got, setGot] = useState<{ id: string; s: Strategy } | null>(null), [err, setErr] = useState("");
  const [pick, setPick] = useState(item.cfg.metric ?? "total"), last = useRef(0), id = s.v?.id;
  useEffect(() => {
    if (!id) return;
    let on = true;
    const t = setTimeout(() => {
      last.current = Date.now();
      rpc<Strategy>("sct_strategy", { p_event: id }).then((r) => { if (on) { setGot({ id, s: r }); setErr(""); } }).catch((e) => { if (on) setErr(errMsg(e)); });
    }, Math.max(0, last.current + GAP - Date.now()));
    return () => { on = false; clearTimeout(t); };
  }, [id, scouted]);
  const e = useMemo(() => (got && got.id === id ? eventSums(got.s) : null), [got, id]);
  // Questions from the season's own scouting form, where they earn points.
  const extra = useMemo(() => (got?.s.pack && e ? allQuestions(got.s.pack).filter((q) => (e.average.by[q.id] ?? 0) > 0).map((q): (typeof METRICS)[number] => [`q:${q.id}`, `${q.label}, points`, seen((t) => t.by[q.id] ?? 0)]) : []), [got, e]);
  const all = [...METRICS, ...extra], [, label, get] = all.find((m) => m[0] === pick) ?? METRICS[0]!;
  const choose = (k: string) => { setPick(k); if (!team) patch(item.id, { metric: k } satisfies Partial<Cfg>); };
  return <Gate of={s} empty={!s.v?.id && "No event is running in Competition."}>{() => {
    if (!e) return <p className={`m-0! ${dim}`}>{err || "Loading…"}</p>;
    const ranked = e.teams.flatMap((t) => { const v = get(t); return v === null ? [] : [{ t: t.team, name: t.name, v: Math.round(v * 10) / 10 }]; }).sort((a, b) => b.v - a.v || a.t - b.t), at = ranked.findIndex((x) => x.t === OUR_TEAM);
    const data: ChartData = { kind: "name", x: ranked.map((x, i) => `${i + 1}. ${x.t}${x.t === OUR_TEAM ? " (us)" : x.name ? ` ${x.name}` : ""}`), s: [{ n: label, v: ranked.map((x) => x.v) }], mark: at };
    return (
      <div className="flex h-full min-h-0 flex-col gap-[0.5em]">
        <div className="flex flex-wrap items-center gap-x-[0.8em] gap-y-[0.3em]">
          <select value={pick} onChange={(x) => choose(x.target.value)} aria-label="What to compare" className="min-w-0 max-w-full rounded-md border border-[color:var(--p-border-strong)] bg-[color:var(--p-input-bg)] px-2 py-[0.3em] text-[max(1em,16px)] text-[color:var(--p-text)] md:text-[1em]">{all.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <span>{at >= 0 ? <>We&apos;re <b>#{at + 1}</b> of {ranked.length}</> : ranked.length ? "We haven't been scouted on this yet" : ""}</span>
        </div>
        <div className="min-h-0 flex-1">{ranked.length ? <Chart data={data} cfg={{}} table={table} name={label} /> : <p className={`m-0! ${dim}`}>Nobody has sent this in yet.</p>}</div>
      </div>
    );
  }}</Gate>;
}
