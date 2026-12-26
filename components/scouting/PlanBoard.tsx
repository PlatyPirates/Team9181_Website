"use client";
// Planning one of our matches: a briefing on all six robots, and a whiteboard for each part of the match.
import { useEffect, useMemo, useRef, useState } from "react";
import { matchName, OUR_TEAM, stationName, STATIONS, thin, type Pack, type Pt } from "@/lib/scouting";
import { along, autosOf, BOARDS, crossings, emptyPlan, expect, usual, type Auto, type BoardKey, type Mark, type PlanData, type SMatch, type TeamSum } from "@/lib/scouting-metrics";
import { box, lbl, Seg, solidBtn } from "@/components/portal/look";
import { inputBase, inputCls } from "@/app/portal/inventory/_components/ui";
import { Codes } from "@/app/scout/_components/Codes";
import { BLUE, Field, INK, PathLine, RED, Robot, turned } from "./Field";
import { n1, pct, quiet } from "./charts";
import { Saved, useDesk } from "./strategy";

const PLAIN: Pack["field"] = { drawing: "plain", image: null, turn: "rotate" };
const TOOLS = [["move", "✥ Move robots"], ["pen", "✎ Pen"], ["arrow", "→ Arrow"], ["text", "T Text"], ["erase", "⌫ Erase"]] as const;
type Tool = (typeof TOOLS)[number][0];
const COLORS = [["#b91c1c", "Red"], ["#1d4ed8", "Blue"], ["#15803d", "Green"], ["#1c1917", "Black"]] as const;
const btn = "portal-surface rounded-xl border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] px-3 py-2 text-[13px] font-bold text-[color:var(--p-text)]! disabled:opacity-50";
const flat = (l: Pt[]) => l.flatMap((p) => [Math.round(p[0]), Math.round(p[1])]);
const pairs = (p: number[]): Pt[] => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i]!, p[2 * i + 1]!]);

/** Where the robots wait when nobody knows better: lined up in front of their own wall. */
const lineUp = (i: number): Pt => (i < 3 ? [905, 110 + i * 140] : [95, 110 + (i - 3) * 140]);

export function PlanPage() {
  const { s, sums } = useDesk();
  const ours = s.matches.filter((m) => m.teams.includes(OUR_TEAM));
  const next = ours.find((m) => !m.score && !m.typed && !sums.checks.some((c) => c.key === m.key)) ?? ours.at(-1);
  const [picked, setPicked] = useState<string | null>(null);
  const [every, setEvery] = useState(false);
  const list = every ? s.matches : ours, m = s.matches.find((x) => x.key === picked) ?? next ?? s.matches[0];
  if (!m) return <p className={`${box} p-4 text-sm ${quiet}`}>Match plans open up once the schedule is in.</p>;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="flex min-w-0 items-center gap-2 text-sm font-semibold">Match
          <select className={`${inputBase} min-w-0`} value={m.key} onChange={(e) => setPicked(e.target.value)}>
            {!list.includes(m) && <option value={m.key}>{matchName(m.key)}</option>}
            {list.map((x) => <option key={x.key} value={x.key}>{matchName(x.key)}{x.time ? ` · ${x.time}` : ""}{x.score ? " · played" : ""}{x === next ? " · next" : ""}</option>)}
          </select></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={every} onChange={(e) => setEvery(e.target.checked)} /> Show matches we&apos;re not in</label>
      </div>
      <MatchPlan key={m.key} m={m} />
    </>
  );
}

function MatchPlan({ m }: { m: SMatch }) {
  const { s, sums, plan, turn } = useDesk();
  const p = plan(m.key) ?? emptyPlan(), us = m.teams.indexOf(OUR_TEAM), red = m.teams.slice(0, 3).map(sums.get), blue = m.teams.slice(3).map(sums.get), [er, eb] = [expect(red), expect(blue)];
  const autos = useMemo(() => Object.fromEntries(m.teams.map((t, i) => [t, autosOf(sums, t, i < 3, turn)])), [m, sums, turn]);
  const them = us < 0 ? [] : us < 3 ? blue : red, worst = [...them].filter((t) => t.n).sort((a, b) => b.teleop - a.teleop)[0];
  const score = (e: ReturnType<typeof expect>, c: string, name: string) => (
    <span className="rounded-full px-3 py-1 text-sm font-bold text-white" style={{ background: c }}>{name} {e ? Math.round(e.points) : "?"}{e && <span className="font-normal opacity-90"> ({Math.round(e.low)}–{Math.round(e.high)})</span>}</span>
  );
  const guess = [er, eb].some((e) => e?.guess), missing = [...(er?.missing ?? red.map((t) => t.team)), ...(eb?.missing ?? blue.map((t) => t.team))];
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="mb-0 font-display text-2xl font-extrabold text-[color:var(--t-title)]">{matchName(m.key)}</h2>
        {us >= 0 && <span className="rounded-full px-3 py-1 text-sm font-bold text-white" style={{ background: us < 3 ? RED : BLUE }}>We&apos;re {stationName(STATIONS[us]!)}</span>}
        {m.time && <span className={`text-sm ${quiet}`}>{m.time}</span>}
        <span className="flex flex-wrap items-center gap-2 lg:ml-auto"><span className={`text-sm ${quiet}`}>{m.score ? "Final score" : "Expected score"}</span>{m.score ? <><b className="text-[color:var(--t-title)]">Red {m.score[0]}, Blue {m.score[1]}.</b> <span className={`text-sm ${quiet}`}>We expected</span></> : null}{score(er, RED, "Red")}{score(eb, BLUE, "Blue")}</span>
      </div>
      {(guess || missing.length > 0) && <p className={`mb-3 text-sm ${quiet}`}>{guess ? "Robots we haven't scouted yet are counted with Statbotics' or The Blue Alliance's estimate. " : ""}{missing.length ? `Nothing is known about ${missing.join(", ")} yet, so the score leaves ${missing.length === 1 ? "it" : "them"} out.` : ""}</p>}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Whiteboard m={m} p={p} autos={autos} field={s.pack?.field ?? PLAIN} autoSeconds={s.pack?.timing.filter((t) => t.step === "auto").reduce((n, t) => n + t.seconds, 0) || 15} />
        <Briefing m={m} worst={worst?.team} />
      </div>
    </>
  );
}

// ---------------------------------------------------------------- the briefing
function Briefing({ m, worst }: { m: SMatch; worst?: number }) {
  const { sums } = useDesk(), us = m.teams.indexOf(OUR_TEAM);
  const order = m.teams.map((t, i) => ({ t, red: i < 3, side: us < 0 ? 0 : t === OUR_TEAM ? 0 : i < 3 === us < 3 ? 1 : 2 })).sort((a, b) => a.side - b.side);
  return (
    <section aria-label="Briefing" className="grid content-start gap-2 sm:grid-cols-2 lg:grid-cols-1">
      {order.map(({ t, red, side }) => <Robotcard key={t} t={sums.get(t)} red={red} tag={us < 0 ? "" : ["Us", "Partner", "Opponent"][side]!} defend={t === worst} />)}
    </section>
  );
}

function Robotcard({ t, red, tag, defend }: { t: TeamSum; red: boolean; tag: string; defend: boolean }) {
  const { sums } = useDesk(), u = usual(t), stats = sums.stats(t.team), bad = t.lines.filter((l) => l.trouble.length), notes = stats.notes.slice(0, 2), level = Object.entries(t.climbs.levels).sort((a, b) => b[1] - a[1])[0]?.[0];
  return (
    <details className={`${box} min-w-0 border-l-[5px]! px-3.5 py-2.5 text-sm`} style={{ borderLeftColor: red ? RED : BLUE }}>
      <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
        <span className="flex items-baseline justify-between gap-2"><span className="min-w-0 truncate"><b className="text-base">{t.team}</b> <span className={quiet}>{t.name}</span></span><span className={`shrink-0 ${quiet}`}>{tag}</span></span>
        <span className="block">{t.n ? `${Math.round(t.total)} points a match` : u ? `About ${Math.round(u.points)} points (estimate)` : "Not scouted yet"}{t.role ? ` · ${t.role}` : ""}{t.climbs.tried ? ` · Climbs ${pct(t.climbs.good / t.climbs.tried)}${level ? `, ${level}` : ""}` : ""}</span>
        {bad.length > 0 && <span className="block text-[color:var(--t-late)]">⚠ Trouble in {bad.length} of {t.n}, last in {matchName(bad.at(-1)!.key)}</span>}
        {defend && <b className="block">Most worth defending: {Math.round(t.teleop)} points in teleop</b>}
      </summary>
      <div className="mt-2 grid gap-1 border-t border-[color:var(--t-row-line)] pt-2">
        {t.n > 0 && <span>Auto {n1(t.auto)} · Teleop {n1(t.teleop)} · Endgame {n1(t.end)}</span>}
        {t.n > 1 && <span>From {Math.round(t.low)} to {Math.round(t.high)}, in {t.n} matches</span>}
        {t.accuracy !== null && <span>{pct(t.accuracy)} of its shots go in</span>}
        {t.defense.held !== null && <span>Defended {t.defense.matches}×, holding back {Math.round(t.defense.held)} points</span>}
        {t.official.rank && <span>Rank {t.official.rank}{t.official.record ? `, ${t.official.record.join("–")}` : ""}</span>}
        {bad.length > 0 && <span>{[...new Set(bad.flatMap((l) => l.trouble))].join(", ")}</span>}
        {notes.map((x, i) => <span key={i} className="break-words">“{x.text}” <span className={quiet}>{matchName(x.match)}</span></span>)}
        {!t.n && !notes.length && <span className={quiet}>Nothing from our scouts yet.</span>}
      </div>
    </details>
  );
}

// ---------------------------------------------------------------- the whiteboard
function Whiteboard({ m, p, autos, field, autoSeconds }: { m: SMatch; p: PlanData; autos: Record<number, Auto[]>; field: Pack["field"]; autoSeconds: number }) {
  const { put } = useDesk();
  const [board, setBoard] = useState<BoardKey>("auto");
  const [tool, setTool] = useState<Tool>("move");
  const [color, setColor] = useState<string>(COLORS[3][0]);
  const [flip, setFlip] = useState(false);
  const [text, setText] = useState("");
  const [live, setLive] = useState<{ robot?: string; at?: Pt; pts?: Pt[] } | null>(null);
  const [play, setPlay] = useState<number | null>(null);
  const [share, setShare] = useState(false);
  const wrap = useRef<HTMLDivElement>(null), gone = useRef<Set<string>>(new Set());
  const b = p.boards[board] ?? { robots: {}, marks: [] };
  const shown = (t: number): Auto | undefined => { const want = p.autos[t]; return want === "none" ? undefined : autos[t]?.find((a) => a.match === want) ?? autos[t]?.[0]; };
  const isAuto = board === "auto";
  const spot = (t: number, i: number): Pt => (live?.robot === String(t) && live.at ? live.at : b.robots[t] ?? (isAuto || board === "teleop" ? shown(t)?.spot ?? null : null) ?? lineUp(i));
  /** The drawn auto, moved along with the robot when someone drags it. */
  const path = (t: number, i: number): Auto | null => { const a = shown(t); return a ? { ...a, spot: spot(t, i) } : null; };
  const list = isAuto ? m.teams.flatMap((t, i) => { const a = path(t, i); return a && a.pts.length ? [{ team: t, auto: a, i }] : []; }) : [];
  // Only partners can agree not to cross, and only while nobody is mid-drag.
  const ours = m.teams.indexOf(OUR_TEAM), sides = ours < 0 ? [0, 3] : [ours < 3 ? 0 : 3];
  const cross = live || !isAuto ? [] : sides.flatMap((from) => crossings(m.teams.slice(from, from + 3).flatMap((t, k) => { const a = path(t, from + k); return a ? [{ team: t, auto: a }] : []; })));

  // Spots close together share one circle, so the field stays readable.
  const spots = cross.reduce<{ at: Pt; soon: boolean }[]>((l, c) => { const near = l.find((x) => Math.hypot(x.at[0] - c.at[0], x.at[1] - c.at[1]) < 90); if (near) near.soon ||= c.soon; else l.push({ at: c.at, soon: c.soon }); return l; }, []);

  const change = (x: Partial<typeof b>) => put(m.key, { ...p, boards: { ...p.boards, [board]: { ...b, ...x } } });
  const near = (at: Pt) => m.teams.map((t, i) => ({ t, d: Math.hypot(spot(t, i)[0] - at[0], spot(t, i)[1] - at[1]) })).sort((x, y) => x.d - y.d)[0]!;
  const touching = (k: Mark, at: Pt) => { const l = pairs(k.p); return k.k === "text" ? Math.abs(l[0]![0] - at[0]) < 20 + (k.t?.length ?? 0) * 7 && Math.abs(l[0]![1] - at[1]) < 24 : l.some((q, i) => { const r = l[i + 1] ?? q, len = Math.hypot(r[0] - q[0], r[1] - q[1]) || 1, f = Math.min(1, Math.max(0, ((at[0] - q[0]) * (r[0] - q[0]) + (at[1] - q[1]) * (r[1] - q[1])) / len ** 2)); return Math.hypot(q[0] + (r[0] - q[0]) * f - at[0], q[1] + (r[1] - q[1]) * f - at[1]) < 18; }); };
  const down = (at: Pt) => {
    if (play !== null) return;
    if (tool === "move") { const n = near(at); if (n.d < 60) setLive({ robot: String(n.t), at }); }
    else if (tool === "pen" || tool === "arrow") setLive({ pts: [at] });
    else if (tool === "text") { if (text.trim()) change({ marks: [...b.marks, { k: "text", c: color, p: flat([at]), t: text.trim().slice(0, 60) }] }); }
    else { gone.current = new Set(); wipe(at); }
  };
  const [wiped, setWiped] = useState<Set<string>>(new Set());
  const wipe = (at: Pt) => { for (const k of b.marks) if (touching(k, at)) gone.current.add(JSON.stringify(k)); setWiped(new Set(gone.current)); };
  const move = (at: Pt) => { if (tool === "erase") wipe(at); else if (live?.robot) setLive({ ...live, at }); else if (live?.pts) setLive({ pts: tool === "arrow" ? [live.pts[0]!, at] : [...live.pts, at] }); };
  const up = (at: Pt) => {
    if (tool === "erase") { if (gone.current.size) change({ marks: b.marks.filter((k) => !gone.current.has(JSON.stringify(k))) }); gone.current = new Set(); setWiped(new Set()); return; }
    if (live?.robot) change({ robots: { ...b.robots, [live.robot]: at.map(Math.round) as Pt } });
    else if (live?.pts) { const pts = tool === "arrow" ? [live.pts[0]!, at] : thin([...live.pts, at], 3); if (pts.length > 1 && Math.hypot(pts[0]![0] - pts.at(-1)![0], pts[0]![1] - pts.at(-1)![1]) + pts.length > 10) change({ marks: [...b.marks, { k: tool as "pen" | "arrow", c: color, p: flat(pts) }] }); }
    setLive(null);
  };

  useEffect(() => {
    if (play === null) return;
    let id = 0;
    // Three times as fast as the real thing.
    const start = performance.now(), run = (t: number) => { const f = ((t - start) / 1000 / autoSeconds) * 3; if (f >= 1.15) setPlay(null); else { setPlay(Math.min(1, f)); id = requestAnimationFrame(run); } };
    id = requestAnimationFrame(run);
    return () => cancelAnimationFrame(id);
    // Only starting and stopping matters, not each frame.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [play === null, autoSeconds]);

  const colorOf = (t: number, i: number) => (t === OUR_TEAM ? INK : i < 3 ? RED : BLUE);
  const marks = [...b.marks.filter((k) => !wiped.has(JSON.stringify(k))), ...(live?.pts && live.pts.length > 1 ? [{ k: tool as "pen" | "arrow", c: color, p: flat(live.pts) }] : [])];
  const picture = async () => {
    const svg = wrap.current?.querySelector("svg");
    if (!svg) return;
    const copy = svg.cloneNode(true) as SVGSVGElement;
    copy.setAttribute("xmlns", "http://www.w3.org/2000/svg"); copy.setAttribute("width", "2000"); copy.setAttribute("height", "1000"); copy.setAttribute("font-family", "sans-serif");
    const img = new Image();
    await new Promise<void>((ok, no) => { img.onload = () => ok(); img.onerror = () => no(new Error("picture")); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`; });
    const c = document.createElement("canvas"), words = p.notes.trim() ? p.notes.trim().split("\n").flatMap((l) => l.match(/.{1,110}(?:\s|$)|\S{110}/g) ?? [""]).slice(0, 10) : [];
    c.width = 2000; c.height = 1115 + words.length * 44;
    const g = c.getContext("2d")!;
    g.fillStyle = "#fffdf8"; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = "#3f0f1a"; g.font = "bold 44px sans-serif"; g.fillText(`${matchName(m.key)}: ${BOARDS.find(([k]) => k === board)![1]}`, 30, 64);
    g.drawImage(img, 0, 95, 2000, 1000);
    g.font = "32px sans-serif"; words.forEach((w, i) => g.fillText(w.trim(), 30, 1140 + i * 44));
    const a = document.createElement("a"); a.href = c.toDataURL("image/png"); a.download = `${matchName(m.key)} ${board}.png`.replace(/ /g, "-").toLowerCase(); a.click();
  };

  const names = (t: number) => (autos[t] ?? []).map((a) => a.match);
  return (
    <section aria-label="Whiteboard" className="min-w-0">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Seg label="Part of the match" active={board} items={BOARDS.map(([key, label]) => ({ key, label }))} onPick={(k) => { setBoard(k as BoardKey); setPlay(null); setLive(null); }} />
        <Saved match={m.key} />
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        {TOOLS.map(([k, l]) => <button key={k} type="button" aria-pressed={tool === k} onClick={() => setTool(k)} className={tool === k ? solidBtn : btn}>{l}</button>)}
        {(tool === "pen" || tool === "arrow" || tool === "text") && <span role="group" aria-label="Color" className="flex gap-1.5 px-1">{COLORS.map(([c, n]) => <button key={c} type="button" aria-label={n} aria-pressed={color === c} onClick={() => setColor(c)} className={`size-9 rounded-full border-[3px] ${color === c ? "border-[color:var(--p-accent)] ring-2 ring-[color:var(--p-accent)]" : "border-white"}`} style={{ background: c }} />)}</span>}
        {isAuto && <button type="button" className={btn} disabled={!list.length} onClick={() => setPlay(play === null ? 0 : null)}>{play === null ? "▶ Play autos" : "■ Stop"}</button>}
        <button type="button" className={btn} disabled={!b.marks.length} onClick={() => change({ marks: b.marks.slice(0, -1) })}>↶ Undo</button>
        <button type="button" className={btn} onClick={() => setFlip(!flip)}>⇄ Flip field</button>
      </div>
      {tool === "text" && <label className="mb-2 block text-sm font-semibold">Type it, then tap where it goes<input className={inputCls} maxLength={60} value={text} onChange={(e) => setText(e.target.value)} placeholder="Wait 3 seconds" /></label>}
      <div ref={wrap}>
        <Field field={field} flip={flip} label={`${matchName(m.key)}, ${board}`} onDown={down} onMove={move} onUp={up}>
          {list.map(({ team, auto, i }) => <g key={`p${team}`} opacity={play === null ? 1 : 0.35}><PathLine start={auto.spot} p={flat(auto.pts)} s={[]} flip={flip} color={colorOf(team, i)} /></g>)}
          {marks.map((k, i) => <Drawn key={i} k={k} flip={flip} />)}
          {m.teams.map((t, i) => { const a = play !== null ? path(t, i) : null; return <Robot key={t} at={(a && a.pts.length ? along(a, play!) : null) ?? spot(t, i)} flip={flip} color={colorOf(t, i)} text={String(t)} />; })}
          {play === null && spots.map((c) => { const [x, y] = turned(flip, c.at); return <g key={c.at.join()} pointerEvents="none"><circle cx={x} cy={y} r="44" fill="none" stroke={c.soon ? "#b91c1c" : "#b45309"} strokeWidth="6" strokeDasharray="12 9" /><text x={x} y={y < 80 ? y + 68 : y - 54} textAnchor="middle" fontSize="21" fontWeight="700" fill={c.soon ? "#b91c1c" : "#92400e"} stroke="#fffdf8" strokeWidth="5" paintOrder="stroke">{c.soon ? "May hit here" : "Paths cross"}</text></g>; })}
        </Field>
      </div>
      {isAuto && cross.length > 0 && <ul className="mb-0 mt-2 list-none p-0 text-sm font-semibold">{cross.map((c) => <li key={`${c.a}${c.b}`}>⚠ {c.a} and {c.b} {c.soon ? "could hit each other in auto." : "cross paths in auto, but probably not at the same time."}</li>)}</ul>}
      <p className={`mb-0 mt-2 text-sm ${quiet}`}>{isAuto ? "Robots start where scouts saw them start, with the auto they ran last." : "Drag robots into place, or draw over the top."}{board === "defense" ? " Mark who defends whom, and where." : ""}</p>
      {isAuto && m.teams.some((t) => names(t).length) && (
        <details className="mt-2 text-sm"><summary className="cursor-pointer font-semibold">Pick a different auto for a robot</summary>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">{m.teams.map((t) => <label key={t}>{t}<select className={inputCls} value={p.autos[t] ?? ""} disabled={!names(t).length} onChange={(e) => { const a = { ...p.autos }; if (e.target.value) a[t] = e.target.value; else delete a[t]; put(m.key, { ...p, autos: a }); }}><option value="">{names(t).length ? "The newest" : "None drawn yet"}</option>{names(t).map((k) => <option key={k} value={k}>As in {matchName(k)}</option>)}<option value="none">Don&apos;t show one</option></select></label>)}</div>
        </details>
      )}
      <Notes p={p} save={(x) => put(m.key, { ...p, ...x })} played={!!m.score || !!m.typed} />
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={btn} onClick={() => picture()}>Download as a picture</button>
        <button type="button" className={btn} aria-expanded={share} onClick={() => setShare(!share)}>{share ? "Hide the code" : "Hand over by QR code"}</button>
        {(b.marks.length > 0 || Object.keys(b.robots).length > 0) && <button type="button" className={btn} onClick={() => { if (window.confirm("Clear the drawing and put the robots back on this board?")) change({ robots: {}, marks: [] }); }}>Clear this board</button>}
      </div>
      {share && <Share match={m.key} p={p} />}
    </section>
  );
}

function Share({ match, p }: { match: string; p: PlanData }) {
  const { s } = useDesk(), parcel = useMemo(() => ({ t: "p" as const, ev: s.event.id, m: match, p }), [s.event.id, match, p]);
  return <div className={`${box} mt-3 p-4 text-center`}><div className="mx-auto max-w-sm"><Codes parcel={parcel} label="Code for this match plan" /></div><p className={`mb-0 mt-2 text-sm ${quiet}`}>On the other phone, open the scouting app, tap Collect and scan this. It works with no signal.</p></div>;
}

function Drawn({ k, flip }: { k: Mark; flip: boolean }) {
  const l = pairs(k.p).map((q) => turned(flip, q));
  if (k.k === "text") return <text x={l[0]![0]} y={l[0]![1]} textAnchor="middle" fontSize="26" fontWeight="700" fill={k.c} stroke="#fffdf8" strokeWidth="6" paintOrder="stroke" pointerEvents="none">{k.t}</text>;
  const [a, b] = [l[Math.max(0, l.length - 2)]!, l.at(-1)!], turn = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  return <g pointerEvents="none"><polyline points={l.map((q) => q.join(",")).join(" ")} fill="none" stroke={k.c} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />{k.k === "arrow" && <path d="M-15 -15L13 0L-15 15Z" fill={k.c} transform={`translate(${b[0]} ${b[1]}) rotate(${turn})`} />}</g>;
}

function Notes({ p, save, played }: { p: PlanData; save: (x: Partial<PlanData>) => void; played: boolean }) {
  return (
    <div className={`${box} mt-3 grid gap-3 p-4`}>
      <label className="block"><span className={lbl}>Plan</span><textarea className={inputCls} rows={3} maxLength={2000} value={p.notes} onChange={(e) => save({ notes: e.target.value })} placeholder="Who does what, and what to do if something breaks" /></label>
      {(played || p.went) && (
        <div><div className={lbl}>Did it go to plan?</div>
          <div className="mt-1 flex flex-wrap items-center gap-2"><Seg label="Did it go to plan?" active={p.went ?? ""} items={[{ key: "yes", label: "Yes" }, { key: "partly", label: "Partly" }, { key: "no", label: "No" }]} onPick={(k) => save({ went: k as PlanData["went"] })} />
            <input aria-label="What happened" className={`${inputBase} min-w-0 flex-1 basis-52`} maxLength={300} value={p.after ?? ""} onChange={(e) => save({ after: e.target.value })} placeholder="What to remember for next time" /></div></div>
      )}
    </div>
  );
}
