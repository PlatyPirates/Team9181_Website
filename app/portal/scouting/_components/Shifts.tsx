"use client";
// Who scouts which robot in each match. Scouts see their own in the scouting app, also with no signal.
import { useMemo, useState } from "react";
import { rpc } from "@/lib/inventory-client";
import { matchName, matchSort, OUR_TEAM, STATIONS, stationName } from "@/lib/scouting";
import { planShifts, type Shift } from "@/lib/scouting-metrics";
import type { EventData } from "./Overview";
import { btnCta, btnGhost, card, inputBase, lbl, muted } from "./ui";
import { Page, useLoad, useSave, useScouting } from "./shell";

interface Person { id: string; name: string; role: string; /** Signed up for the competition in Team Events. */ going: boolean }
interface ShiftData { crew: string[]; people: Person[]; shifts: Shift[] }
type Everything = ShiftData & Pick<EventData, "matches" | "coverage">;

export function ShiftsPage() {
  const { boot, can } = useScouting(), ev = boot.events.find((e) => e.active) ?? boot.events[0];
  const { data, err, reload } = useLoad<Everything | null>(ev?.id ?? "", async () => {
    if (!ev) return null;
    const [a, b] = await Promise.all([rpc<ShiftData>("sct_shift_list", { p_event: ev.id }), rpc<EventData>("sct_event", { p_event: ev.id })]);
    return { ...a, matches: b.matches, coverage: b.coverage };
  });
  return (
    <Page title="Shifts" sub={ev ? `Who scouts which robot at ${ev.name}. Each scout sees their own in the scouting app.` : undefined}>
      {err && <p role="alert" className="text-[color:var(--p-error-text)]">{err}</p>}
      {data && ev && (!data.matches.length ? <p className={`${card} p-4 text-sm ${muted}`}>Shifts can be planned once the schedule is in.</p> : can("shifts") ? <Plan key={ev.id} event={ev.id} d={data} reload={reload} /> : <Table d={data} shifts={data.shifts} />)}
      {!ev && <p className={`${card} p-4 text-sm ${muted}`}>Once an event is set up, shifts show here.</p>}
    </Page>
  );
}

function Plan({ event, d, reload }: { event: string; d: Everything; reload: () => Promise<void> }) {
  const { save, busy, mark } = useSave();
  const [crew, setCrew] = useState<string[]>(d.crew.length ? d.crew : d.people.filter((p) => p.going && p.role === "student").map((p) => p.id));
  const [mine, setMine] = useState<Shift[] | null>(null);
  const [block, setBlock] = useState(6);
  const [from, setFrom] = useState("next");
  const [find, setFind] = useState("");
  const shifts = mine ?? d.shifts, quals = d.matches.filter(([k]) => k[0] !== "p");
  // Matches someone has already scouted stay as they were.
  const last = quals.filter(([k]) => d.coverage[k]?.length).at(-1)?.[0], start = from === "next" ? quals.findIndex(([k]) => !last || matchSort(k, last) > 0) : 0, todo = start < 0 ? [] : quals.slice(start);
  const fill = () => { const keys = new Set(todo.map(([k]) => k)); setMine([...shifts.filter(([k]) => !keys.has(k)), ...planShifts(todo.map(([key, teams]) => ({ key, teams })), crew, block, OUR_TEAM)]); };
  const put = (k: string, st: string, was: string | null, to: string) => {
    let l = shifts.filter((x) => !(x[0] === k && x[1] === st && x[2] === was));
    // Someone who was on another robot in this match trades places.
    const other = to ? l.find((x) => x[0] === k && x[2] === to) : undefined;
    if (other) { l = l.filter((x) => x !== other); if (was) l.push([k, other[1], was]); }
    if (to) l.push([k, st, to]);
    setMine(l);
  };
  const go = () => save(async () => { await rpc("sct_shifts_save", { p_event: event, p_crew: crew, p_keys: [...new Set([...d.shifts, ...shifts].map((x) => x[0]))], p_shifts: shifts }); await reload(); setMine(null); }, "✓ Saved. Devices get them the next time they're online.");
  const word = find.trim().toLowerCase(), people = [...d.people].sort((a, b) => Number(crew.includes(b.id)) - Number(crew.includes(a.id)) || Number(b.going) - Number(a.going)).filter((p) => !word || p.name.toLowerCase().includes(word));
  return (
    <>
      <section className={`${card} mb-5 grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_300px]`}>
        <div className="min-w-0"><h2 className={`font-body ${lbl}`}>Who&apos;s scouting ({crew.length})</h2>
          <p className={`mb-2 mt-1 text-sm ${muted}`}>Leave out the drive team and pit crew.{d.people.some((p) => p.going) ? " People marked ★ signed up in Team Events." : ""}</p>
          <input type="search" aria-label="Find someone" placeholder="Find someone" className={`${inputBase} mb-2 w-full sm:w-64`} value={find} onChange={(e) => setFind(e.target.value)} />
          <div className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto">{people.map((p) => { const on = crew.includes(p.id); return <button key={p.id} type="button" aria-pressed={on} onClick={() => setCrew(on ? crew.filter((x) => x !== p.id) : [...crew, p.id])} className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${on ? "border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]!" : "border-[color:var(--p-border-strong)] text-[color:var(--p-text)]!"}`}>{on ? "✓ " : ""}{p.name}{p.going ? " ★" : ""}</button>; })}</div></div>
        <div className="grid content-start gap-3">
          <label className="text-sm font-semibold">Swap groups every<select className={`${inputBase} mt-1 w-full`} value={block} onChange={(e) => setBlock(Number(e.target.value))}>{[3, 4, 5, 6, 8, 10, 12].map((n) => <option key={n} value={n}>{n} matches</option>)}</select></label>
          <label className="text-sm font-semibold">Fill in<select className={`${inputBase} mt-1 w-full`} value={from} onChange={(e) => setFrom(e.target.value)}><option value="next">From the next match on</option><option value="all">The whole schedule</option></select></label>
          <button type="button" className={btnGhost} disabled={!crew.length || !todo.length} onClick={fill}>Make the shifts</button>
          <p className={`mb-0 text-sm ${muted}`}>{!crew.length ? "Pick who's scouting first." : !todo.length ? "Every match has been scouted." : crew.length < 6 ? `With ${crew.length} scouts, ${6 - crew.length} ${crew.length === 5 ? "robot stays" : "robots stay"} open in each match.` : crew.length < 12 ? "Six are on at a time, so breaks are short. With 12 or more, everyone gets a full break." : crew.length > 12 ? "Spare scouts double up on teams in our next match." : "Two groups of six take turns."}</p>
        </div>
      </section>
      <div className="sticky top-0 z-20 mb-3 flex flex-wrap items-center gap-3 bg-[color:var(--p-bg)] py-2"><button type="button" className={btnCta} disabled={busy || (!mine && crew.join() === d.crew.join())} onClick={go}>Save shifts</button>{mine && <button type="button" className={btnGhost} onClick={() => setMine(null)}>Undo changes</button>}{mine ? <span className={`text-sm ${muted}`}>Not saved yet</span> : mark}</div>
      <Table d={d} shifts={shifts} crew={crew} put={put} />
    </>
  );
}

function Table({ d, shifts, crew, put }: { d: Everything; shifts: Shift[]; crew?: string[]; put?: (k: string, st: string, was: string | null, to: string) => void }) {
  const names = useMemo(() => new Map(d.people.map((p) => [p.id, p.name])), [d.people]);
  const at = useMemo(() => { const m = new Map<string, string[]>(); for (const [k, st, id] of shifts) m.set(`${k}${st}`, [...(m.get(`${k}${st}`) ?? []), id]); return m; }, [shifts]);
  const [old, setOld] = useState(false);
  const list = d.matches.filter(([k]) => k[0] !== "p"), last = list.findLastIndex(([k]) => d.coverage[k]?.length), over = new Set(list.filter(([k], i) => i < last || (d.coverage[k]?.length ?? 0) >= 6).map(([k]) => k)), done = (k: string) => over.has(k), shown = old ? list : list.filter(([k]) => !done(k));
  const choices = [...new Set([...(crew ?? []), ...shifts.map((x) => x[2])])].sort((a, b) => (names.get(a) ?? "").localeCompare(names.get(b) ?? ""));
  if (!put && !shifts.length) return <p className={`${card} p-4 text-sm ${muted}`}>No shifts have been planned yet. Scouts can pick any robot in the scouting app.</p>;
  return (
    <>
      {list.some(([k]) => done(k)) && <label className="mb-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={old} onChange={(e) => setOld(e.target.checked)} /> Show matches that are done</label>}
      <ul className="m-0 grid list-none gap-2 p-0">{shown.map(([k, teams, time]) => { const open = STATIONS.filter((st) => !at.get(`${k}${st}`)?.length).length; return (
        <li key={k} className={`${card} grid gap-x-4 gap-y-2 p-3 lg:grid-cols-[9rem_minmax(0,1fr)] ${teams.includes(OUR_TEAM) ? "!border-[#c9a24b] ring-1 ring-[#c9a24b]" : ""}`}>
          <div><b>{matchName(k)}</b><span className={`block text-xs ${muted}`}>{time}</span>{open > 0 && shifts.length > 0 && <span className="text-xs font-semibold text-[color:var(--t-late)]">{open} open</span>}</div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 xl:grid-cols-6">{STATIONS.map((st, i) => { const ids = at.get(`${k}${st}`) ?? []; return (
            <div key={st} className={`min-w-0 rounded-lg border-2 px-1.5 py-1 ${st[0] === "r" ? "border-[#b91c1c]" : "border-[#1d4ed8]"} ${ids.length ? "" : "border-dashed"}`}>
              <div className="flex justify-between text-xs font-bold"><span className="font-mono">{teams[i]}</span><span className={muted}>{stationName(st)}</span></div>
              {put ? [...ids, ...(ids.length ? [] : [null])].map((id) => <select key={id ?? "open"} aria-label={`${matchName(k)}, ${stationName(st)}`} className="w-full min-w-0 bg-transparent py-1 text-sm" value={id ?? ""} onChange={(e) => put(k, st, id, e.target.value)}><option value="">Open</option>{choices.map((c) => <option key={c} value={c}>{names.get(c) ?? "Someone who left"}</option>)}</select>)
                : <div className="truncate py-1 text-sm">{ids.map((id) => names.get(id) ?? "?").join(", ") || "Open"}</div>}
            </div>); })}</div>
        </li>); })}</ul>
    </>
  );
}
