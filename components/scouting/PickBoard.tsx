"use client";
// Who we'd pick: ranked by what matters most to us, put in the final order by hand, then crossed off during alliance selection.
import { useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { matchName, OUR_TEAM, type Pack } from "@/lib/scouting";
import { autosOf, crossings, emptyPicks, fits, ordered, usual, WEIGHTS, type Fit, type PickData, type TeamSum } from "@/lib/scouting-metrics";
import { downloadCsv } from "@/lib/inventory-client";
import { box, lbl, Seg, solidBtn } from "@/components/portal/look";
import { inputBase } from "@/app/portal/inventory/_components/ui";
import { BLUE, Field, INK, PathLine, Robot } from "./Field";
import { n1, Nothing, pct, quiet } from "./charts";
import { Saved, useDesk } from "./strategy";

const btn = "portal-surface rounded-xl border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] px-3 py-2 text-[13px] font-bold text-[color:var(--p-text)]! disabled:opacity-50";
const PLAIN: Pack["field"] = { drawing: "plain", image: null, turn: "rotate" };
const climbText = (t: TeamSum) => (t.climbs.tried ? `${pct(t.climbs.good / t.climbs.tried)}` : t.n ? "None" : "–");
const level = (t: TeamSum) => Object.entries(t.climbs.levels).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";

export function PickPage() {
  const { s, sums, picks, put } = useDesk();
  const d = picks ?? emptyPicks();
  const [view, setView] = useState<"list" | "compare" | "us">("list");
  const save = (x: Partial<PickData>) => put(null, { ...d, ...x });
  const list = useMemo(() => ordered(fits(sums, d.weights, [OUR_TEAM]), d.order), [sums, d.weights, d.order]);
  if (s.picks === null) return <p className={`${box} p-4 text-sm ${quiet}`}>The picklist isn&apos;t turned on for your account. Ask a Lead.</p>;
  if (!s.teams.length) return <Nothing>The picklist fills in once the event has its teams.</Nothing>;
  if (d.live) return <Live list={list} d={d} save={save} />;
  const csv = () => downloadCsv(`picklist-${s.event.code ?? "event"}.csv`, [["Order", "Team", "Name", "Fit", "Points a match", "Auto", "Teleop", "Endgame", "Climb", "Matches", "Matches without trouble", "Defense held back", "EPA", "Rank", "Why", "Do not pick"],
    ...list.map((f, i) => [i + 1, f.team.team, f.team.name, f.fit === null ? "" : Math.round(f.fit * 100), n1(f.team.total), n1(f.team.auto), n1(f.team.teleop), n1(f.team.end), climbText(f.team), f.team.n, f.team.clean, f.team.defense.held === null ? "" : n1(f.team.defense.held), f.team.official.epa ?? "", f.team.official.rank ?? "", f.why, d.no[f.team.team] ?? ""])]);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Seg label="View" active={view} items={[{ key: "list", label: "Picklist" }, { key: "compare", label: "Compare two" }, { key: "us", label: "Why pick us" }]} onPick={(k) => setView(k as typeof view)} />
        {view === "list" && <button type="button" className={btn} onClick={csv}>Download spreadsheet</button>}<Saved match={null} />
      </div>
      {view === "compare" ? <Compare list={list} /> : view === "us" ? <WhyUs /> : <List list={list} d={d} save={save} />}
    </>
  );
}

// ---------------------------------------------------------------- the list
function List({ list, d, save }: { list: Fit[]; d: PickData; save: (x: Partial<PickData>) => void }) {
  const { s } = useDesk();
  const [open, setOpen] = useState<number | null>(null);
  const good = list.filter((f) => d.no[f.team.team] === undefined), no = list.filter((f) => d.no[f.team.team] !== undefined);
  // While a row is being dragged, this is the order on screen.
  const [drag, setDrag] = useState<{ team: number; order: number[] } | null>(null);
  const at = useRef<number | null>(null), rows = useRef<HTMLOListElement>(null);
  const byTeam = new Map(good.map((f) => [f.team.team, f])), shown = drag ? drag.order.map((t) => byTeam.get(t)).filter((f): f is Fit => !!f) : good;
  // Placing one team by hand fixes everyone above it too, so the list reads the way it looked.
  const place = (order: number[], team: number) => { const upTo = Math.max(order.indexOf(team), ...d.order.map((t) => order.indexOf(t))); save({ order: order.slice(0, upTo + 1) }); };
  const shift = (team: number, by: number) => { const o = good.map((f) => f.team.team), i = o.indexOf(team), j = i + by; if (j < 0 || j >= o.length) return; [o[i], o[j]] = [o[j]!, o[i]!]; place(o, team); };
  const grab = (team: number) => ({
    onPointerDown: (e: PointerEvent) => { e.currentTarget.setPointerCapture(e.pointerId); at.current = e.pointerId; setDrag({ team, order: good.map((f) => f.team.team) }); },
    onPointerMove: (e: PointerEvent) => {
      if (at.current !== e.pointerId || !drag || !rows.current) return;
      const others = [...rows.current.children].filter((r) => (r as HTMLElement).dataset.team !== String(team)), i = others.filter((r) => { const b = r.getBoundingClientRect(); return b.top + b.height / 2 < e.clientY; }).length;
      const order = drag.order.filter((t) => t !== team); order.splice(i, 0, team);
      if (order.join() !== drag.order.join()) setDrag({ team, order });
      if (e.clientY < 90) window.scrollBy(0, -12); else if (e.clientY > window.innerHeight - 90) window.scrollBy(0, 12);
    },
    onPointerUp: () => { if (drag && drag.order.join() !== good.map((f) => f.team.team).join()) place(drag.order, team); at.current = null; setDrag(null); },
    onPointerCancel: () => { at.current = null; setDrag(null); },
  });
  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
      <div className="grid gap-3 lg:sticky lg:top-4">
        <section className={`${box} p-4`}><h2 className="mb-2 font-display text-lg font-bold text-[color:var(--t-title)]">What matters most</h2>
          {WEIGHTS.map(([k, l]) => <label key={k} className="mb-2.5 block text-sm font-semibold"><span className="flex justify-between"><span>{l}</span><span className="tabular-nums">{d.weights[k]}</span></span><input type="range" min={0} max={100} step={5} value={d.weights[k]} onChange={(e) => save({ weights: { ...d.weights, [k]: Number(e.target.value) } })} className="block w-full accent-[color:var(--c-bar)]" /></label>)}
          <p className={`mb-0 text-sm ${quiet}`}>Then drag teams into the final order. Teams you haven&apos;t placed follow by fit.</p>
          {d.order.length > 0 && <button type="button" className="mt-2 text-sm font-semibold text-[color:var(--p-accent)]! underline" onClick={() => { if (window.confirm("Forget the order set by hand, and rank everyone by fit?")) save({ order: [] }); }}>Go back to ranking by fit</button>}
        </section>
        <button type="button" className={`${solidBtn} w-full !py-3.5 !text-base`} onClick={() => save({ live: true })}>Start live selection</button>
      </div>
      <div className="min-w-0">
        <ol ref={rows} className={`${box} m-0 list-none p-0`}>
          {shown.map((f, i) => {
            const t = f.team;
            return (
              <li key={t.team} data-team={t.team} className={`border-b border-[color:var(--t-row-line)] last:border-b-0 ${drag?.team === t.team ? "relative z-10 bg-[color:var(--t-chip)] shadow-lg" : ""}`}>
                <div className="flex min-w-0 items-center gap-2 px-2 py-2 sm:gap-3 sm:px-3">
                  <button type="button" aria-label={`Move ${t.team}. Drag it, or use the up and down arrow keys.`} className="grid h-10 w-8 shrink-0 cursor-grab touch-none place-items-center text-lg text-[color:var(--t-muted)]" {...grab(t.team)} onKeyDown={(e) => { if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); shift(t.team, e.key === "ArrowUp" ? -1 : 1); } }}>⠿</button>
                  <span className={`w-6 shrink-0 text-right tabular-nums ${d.order.includes(t.team) ? "font-bold" : quiet}`}>{i + 1}</span>
                  <button type="button" aria-expanded={open === t.team} onClick={() => setOpen(open === t.team ? null : t.team)} className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5 text-left md:grid-cols-[minmax(0,1fr)_6rem_19rem]">
                    <span className="min-w-0 truncate"><b>{t.team}</b> <span className={`text-sm ${quiet}`}>{t.name}</span></span>
                    <span role="img" aria-label={`Fit ${f.fit === null ? "unknown" : Math.round(f.fit * 100)} of 100`} className="h-2.5 w-20 rounded-full bg-[color:var(--c-track)] md:w-full"><span className="block h-full rounded-full bg-[color:var(--c-bar)]" style={{ width: `${(f.fit ?? 0) * 100}%` }} /></span>
                    <span className={`min-w-0 text-sm ${quiet} max-md:col-span-2 md:order-last md:col-span-3`}>{f.why}</span>
                    <span className="text-sm tabular-nums max-md:col-span-2 md:text-right">{t.n ? <><b>{Math.round(t.total)}</b> points · {t.climbs.tried ? `climb ${climbText(t)}` : "no climbs"} · worked {t.clean} of {t.n}</> : (usual(t) ? `EPA ${Math.round(usual(t)!.points)}` : "")}</span>
                  </button>
                </div>
                {open === t.team && <More f={f} onNo={(why) => save({ no: { ...d.no, [t.team]: why }, order: d.order.filter((x) => x !== t.team) })} />}
              </li>
            );
          })}
        </ol>
        {no.length > 0 && (
          <section className="mt-4 rounded-[14px] border border-[color:var(--p-error-border)] bg-[color:var(--p-error-bg)] p-4 text-[color:var(--p-error-text)]"><h2 className="mb-1 font-display text-lg font-bold !text-inherit">Do not pick</h2>
            <ul className="m-0 grid list-none gap-1 p-0">{no.map((f) => <li key={f.team.team} className="flex flex-wrap items-baseline gap-x-2"><b>{f.team.team}</b><span className="min-w-0 break-words">{d.no[f.team.team] || "No reason given"}</span><button type="button" className="text-sm font-semibold !text-inherit underline" onClick={() => { const n = { ...d.no }; delete n[f.team.team]; save({ no: n }); }}>Put back</button></li>)}</ul></section>
        )}
        <p className={`mt-3 text-sm ${quiet}`}>Points, climbs and reliability come from our scouts. EPA comes from Statbotics.{s.official?.source ? ` Ranks come from ${s.official.source}.` : ""} The bar is fit: how close a team is to the best at the event in what matters to you.</p>
      </div>
    </div>
  );
}

function More({ f, onNo }: { f: Fit; onNo: (why: string) => void }) {
  const [why, setWhy] = useState(""), t = f.team;
  return (
    <div className="grid gap-4 bg-[color:var(--t-note)] p-4 md:grid-cols-2">
      <div><dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm"><Facts t={t} /></dl>
        <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); onNo(why.trim()); }}><input aria-label="Why not to pick them" className={`${inputBase} min-w-0 flex-1 basis-40`} maxLength={160} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Reason, such as lost connection in 5 matches" /><button className={btn}>Do not pick</button></form></div>
      <Together team={t.team} />
    </div>
  );
}

const FACTS: [string, (t: TeamSum) => string][] = [
  ["Points a match", (t) => (t.n ? `${n1(t.total)} (${Math.round(t.low)} to ${Math.round(t.high)})` : "–")], ["Auto", (t) => (t.n ? n1(t.auto) : "–")], ["Teleop", (t) => (t.n ? n1(t.teleop) : "–")], ["Endgame", (t) => (t.n ? n1(t.end) : "–")],
  ["Climb", (t) => (t.climbs.tried ? `${t.climbs.good} of ${t.climbs.tried} tries${level(t) ? `, mostly ${level(t)}` : ""}` : t.n ? "Never tried" : "–")], ["Worked", (t) => (t.n ? `${t.clean} of ${t.n} matches` : "–")], ["Accuracy", (t) => (t.accuracy === null ? "–" : pct(t.accuracy))],
  ["Defense", (t) => (t.defense.held === null ? (t.defense.matches ? `${t.defense.matches} matches` : "–") : `Held back ${n1(t.defense.held)}, fouls cost ${n1(t.defense.fouls)}`)], ["Rank", (t) => (t.official.rank ? `${t.official.rank}${t.official.record ? ` (${t.official.record.join("–")})` : ""}` : "–")], ["EPA", (t) => (t.official.epa === undefined ? "–" : n1(t.official.epa))],
];
const Facts = ({ t }: { t: TeamSum }) => <>{FACTS.map(([l, v]) => <div key={l} className="contents"><dt className={quiet}>{l}</dt><dd className="m-0 font-semibold">{v(t)}</dd></div>)}</>;

/** Their newest auto and ours on one field, as if both were blue. */
function Together({ team }: { team: number }) {
  const { s, sums, turn } = useDesk(), [n, setN] = useState(0), theirs = autosOf(sums, team, false, turn), ours = autosOf(sums, OUR_TEAM, false, turn);
  const a = theirs[Math.min(n, theirs.length - 1)], b = ours[0];
  if (!a) return <p className={`mb-0 text-sm ${quiet}`}>Nobody has drawn an auto for {team} yet.</p>;
  const cross = b ? crossings([{ team, auto: a }, { team: OUR_TEAM, auto: b }])[0] : undefined;
  return (
    <div className="min-w-0"><div className="mb-1 flex flex-wrap items-center gap-2 text-sm"><b>Their auto{b ? " with ours" : ""}</b>{theirs.length > 1 && <select aria-label="Which auto" className={`${inputBase} !py-1`} value={n} onChange={(e) => setN(Number(e.target.value))}>{theirs.map((x, i) => <option key={x.match} value={i}>{matchName(x.match)}</option>)}</select>}</div>
      <Field field={s.pack?.field ?? PLAIN} label={`Autos of ${team} and ${OUR_TEAM}`}>
        {b && <><PathLine start={b.spot} p={b.pts.flat()} s={[]} color={INK} />{b.spot && <Robot at={b.spot} color={INK} text={String(OUR_TEAM)} />}</>}
        <PathLine start={a.spot} p={a.pts.flat()} s={[]} color={BLUE} />{a.spot && <Robot at={a.spot} color={BLUE} text={String(team)} />}
        {cross && <circle cx={cross.at[0]} cy={cross.at[1]} r="44" fill="none" stroke={cross.soon ? "#b91c1c" : "#b45309"} strokeWidth="6" strokeDasharray="12 9" />}
      </Field>
      <p className={`mb-0 mt-1 text-sm ${cross ? "font-semibold" : quiet}`}>{!b ? "None of our own autos are drawn yet." : cross?.soon ? "⚠ These two could hit each other." : cross ? "Their paths cross, but not at the same time." : "✓ They stay out of each other's way."}</p></div>
  );
}

// ---------------------------------------------------------------- compare
function Compare({ list }: { list: Fit[] }) {
  const { sums } = useDesk(), [two, setTwo] = useState<[number, number]>([list[0]?.team.team ?? 0, list[1]?.team.team ?? 0]);
  const pick = (i: 0 | 1) => <select aria-label={i ? "Second team" : "First team"} className={`${inputBase} w-full min-w-0`} value={two[i]} onChange={(e) => setTwo(i ? [two[0], Number(e.target.value)] : [Number(e.target.value), two[1]])}>{[...sums.teams].map((t) => <option key={t.team} value={t.team}>{t.team} {t.name}</option>)}</select>;
  const [a, b] = [sums.get(two[0]), sums.get(two[1])];
  return (
    <div className="grid gap-4"><div className={`${box} overflow-x-auto p-4`}><table className="w-full table-fixed text-left"><thead><tr><th className="w-28" scope="col"><span className="sr-only">Measure</span></th><th scope="col" className="pr-3">{pick(0)}</th><th scope="col">{pick(1)}</th></tr></thead>
      <tbody>{FACTS.map(([l, v]) => <tr key={l} className="border-b border-[color:var(--t-row-line)] last:border-0"><th scope="row" className={`py-2 text-sm font-normal ${quiet}`}>{l}</th><td className="py-2 pr-3 font-semibold">{v(a)}</td><td className="py-2 font-semibold">{v(b)}</td></tr>)}
        <tr><th scope="row" className={`py-2 align-top text-sm font-normal ${quiet}`}>Why</th>{two.map((t, i) => <td key={i} className="py-2 pr-3 align-top text-sm">{list.find((f) => f.team.team === t)?.why}</td>)}</tr></tbody></table></div>
      <div className="grid gap-4 md:grid-cols-2">{two.map((t, i) => <div key={i} className={`${box} p-4`}>{t === OUR_TEAM ? <p className={`mb-0 text-sm ${quiet}`}>That&apos;s us.</p> : <Together key={t} team={t} />}</div>)}</div></div>
  );
}

// ---------------------------------------------------------------- a card to show other teams
function WhyUs() {
  const { s, sums, turn } = useDesk(), t = sums.get(OUR_TEAM), auto = autosOf(sums, OUR_TEAM, false, turn)[0], got = sums.teams.filter((x) => x.n);
  if (!t.n) return <Nothing>This fills in from our own matches, so have someone scout {OUR_TEAM} too.</Nothing>;
  const rank = (f: (x: TeamSum) => number) => got.filter((x) => f(x) > f(t)).length + 1;
  // Only what we're good at: this is a card to win someone over.
  const lines: [string, string, number][] = [[`${Math.round(t.total)}`, "points a match on average", rank((x) => x.total)], [`${Math.round(t.high)}`, "points in our best match", rank((x) => x.high)], [n1(t.auto), "points in auto", rank((x) => x.auto)], ...(t.climbs.good ? [[pct(t.climbs.good / t.climbs.tried), `of our climbs work${level(t) ? `, mostly ${level(t)}` : ""}`, rank((x) => x.climbPoints)] as [string, string, number]] : []), [`${t.clean} of ${t.n}`, "matches with nothing broken", rank((x) => x.clean / x.n)], ...(t.defense.held !== null && t.defense.held > 0 ? [[n1(t.defense.held), "points held back when we defend", rank((x) => x.defense.held ?? 0)] as [string, string, number]] : [])];
  const best = [...lines].sort((a, b) => a[2] - b[2]).slice(0, 4);
  return (
    <div className="max-w-3xl"><p className={`text-sm ${quiet}`}>Show this to teams near the top before alliance selection. It picks our four strongest numbers.</p>
      <section className="rounded-2xl bg-[#3f0f1a] p-6 text-[#fffdf8]"><h2 className="mb-0 font-display text-3xl font-extrabold !text-[#fffdf8]">{OUR_TEAM} {t.name}</h2>
        <p className="mb-4 opacity-85">{s.event.name}{t.official.rank ? ` · Rank ${t.official.rank}` : ""}{t.official.record ? ` · ${t.official.record.join("–")}` : ""}</p>
        <dl className="m-0 grid grid-cols-2 gap-3">{best.map(([v, l, r]) => <div key={l} className="flex flex-col-reverse justify-end rounded-xl bg-white/10 p-4"><dt className="text-sm">{l}{r <= 5 && got.length > 5 ? <b className="block text-[#e0c377]">{r === 1 ? "Best" : `Number ${r}`} of {got.length} here</b> : null}</dt><dd className="m-0 font-display text-3xl font-extrabold">{v}</dd></div>)}</dl>
        {auto && <div className="mt-4"><p className="mb-1 text-sm font-semibold">Our auto, as blue</p><Field field={s.pack?.field ?? PLAIN} label="Our auto"><PathLine start={auto.spot} p={auto.pts.flat()} s={[]} color={INK} />{auto.spot && <Robot at={auto.spot} color={INK} text={String(OUR_TEAM)} />}</Field></div>}
      </section></div>
  );
}

// ---------------------------------------------------------------- alliance selection
function Live({ list, d, save }: { list: Fit[]; d: PickData; save: (x: Partial<PickData>) => void }) {
  const { s, sums } = useDesk(), [find, setFind] = useState("");
  const left = list.filter((f) => d.no[f.team.team] === undefined && d.taken[f.team.team] === undefined), gone = Object.keys(d.taken).map(Number), top = left[0];
  const take = (t: number) => save({ taken: { ...d.taken, [t]: 0 } }), back = (t: number) => { const n = { ...d.taken }; delete n[t]; save({ taken: n }); };
  const hits = find ? s.teams.filter((t) => String(t.team).startsWith(find) && d.taken[t.team] === undefined && t.team !== OUR_TEAM).slice(0, 6) : [];
  const row = (f: Fit, i: number): ReactNode => (
    <li key={f.team.team} className="flex min-w-0 items-center gap-3 border-b border-[color:var(--t-row-line)] px-3 py-2.5 last:border-b-0"><span className={`w-6 text-right tabular-nums ${quiet}`}>{i + 2}</span><span className="min-w-0 flex-1"><b className="text-lg">{f.team.team}</b> <span className={quiet}>{f.team.name}</span><span className={`block text-sm ${quiet}`}>{f.why}</span></span><button type="button" className={`${btn} min-h-12 min-w-20`} onClick={() => take(f.team.team)}>Taken</button></li>
  );
  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-3 flex flex-wrap items-center gap-3"><Saved match={null} /><button type="button" className={`${btn} ml-auto`} onClick={() => save({ live: false })}>End live selection</button></div>
      {top ? (
        <section aria-label="Next best" className="mb-4 flex flex-wrap items-center gap-4 rounded-2xl bg-[color:var(--p-cta-bg)] p-5 text-[color:var(--p-cta-text)]"><div className="min-w-0 flex-1 basis-52"><div className="text-sm font-semibold">Best one left</div><div className="font-display text-4xl font-extrabold">{top.team.team}</div><div className="truncate">{top.team.name}</div><div className="text-sm">{top.why}{top.team.n ? ` · ${Math.round(top.team.total)} points a match` : ""}</div></div><button type="button" className={`${btn} min-h-14 px-6 !text-base`} onClick={() => take(top.team.team)}>Taken</button></section>
      ) : <Nothing>Everyone on the list has been taken.</Nothing>}
      <div className="mb-3"><label className={lbl} htmlFor="gone">Another team was just picked</label>
        <input id="gone" inputMode="numeric" autoComplete="off" className={`${inputBase} mt-1 w-full !text-lg`} placeholder="Type its number" value={find} onChange={(e) => setFind(e.target.value.replace(/\D/g, "").slice(0, 5))} />
        {find && <div className="mt-2 flex flex-wrap gap-2">{hits.map((t) => <button key={t.team} type="button" className={`${btn} min-h-12`} onClick={() => { take(t.team); setFind(""); }}>{t.team} {t.name} is taken</button>)}{!hits.length && <span className={`text-sm ${quiet}`}>No team left with that number.</span>}</div>}</div>
      <ol className={`${box} m-0 list-none p-0`}>{left.slice(1, 25).map(row)}</ol>
      {gone.length > 0 && <section className="mt-4"><h2 className={lbl}>Taken ({gone.length})</h2><div className="mt-1.5 flex flex-wrap gap-2">{gone.map((t) => <button key={t} type="button" title={`Put ${t} back`} aria-label={`Put ${t} back`} onClick={() => back(t)} className={btn}><s>{t}</s> ↶</button>)}</div>
        <button type="button" className="mt-2 text-sm font-semibold text-[color:var(--p-accent)]! underline" onClick={() => { if (window.confirm("Put every taken team back on the list?")) save({ taken: {} }); }}>Start over</button></section>}
      <p className={`mt-3 text-sm ${quiet}`}>{s.official?.teams && sums.teams.some((t) => t.official.rank) ? `Rank order: ${sums.teams.filter((t) => t.official.rank).sort((a, b) => a.official.rank! - b.official.rank!).slice(0, 8).map((t) => t.team).join(", ")}.` : ""} Other devices with the picklist open see each change while there&apos;s a connection.</p>
    </div>
  );
}
