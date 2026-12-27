"use client";
// Checklist, batteries, history, and the small pit screen for members without Pit Crew.
import { useMemo, useState } from "react";
import { BatteryList, DOT, MatchBattery, matchLabel, type Saves } from "@/app/pit/Batteries";
import { box, Btn, field, head, lbl, muted, Note } from "@/app/scout/_components/ui";
import { MatchDayView } from "@/components/scouting/MatchDay";
import { rpc } from "@/lib/inventory-client";
import { colorOf, isRed, type Row } from "@/lib/match-day";
import { byArea } from "@/lib/pit-crew";
import { matchName } from "@/lib/scouting";
import { Card } from "./Problems";
import { useCrew } from "./state";

export function ChecklistTab() {
  const { crew, next, rows, change } = useCrew();
  const [pick, setPick] = useState<string | null>(null);
  const match = pick ?? next?.key ?? crew.matches.at(-1) ?? null;
  const items = crew.items ?? [], done = new Map((crew.ticks ?? []).filter((t) => t[0] === match).map((t) => [t[1], t[2]]));
  const n = items.filter((i) => done.has(i.id)).length, row = rows.find((r) => r.key === match);
  if (!match || !crew.event) return <p className={`${box} mb-0`}>The checklist starts when the current event has our matches. Every match gets a fresh one.</p>;
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className={head}>Before {matchName(match)}</h2><p className={`mb-0 ${n === items.length ? "font-bold text-[#15803d] [[data-portal-theme=dark]_&]:text-[#7fc48c]" : muted}`}>{n === items.length ? "✓ Ready to go" : `${n} of ${items.length} done`}</p></div>
        <label className="min-w-0"><span className="sr-only">Match</span><select className={field} value={match} onChange={(e) => setPick(e.target.value === next?.key ? null : e.target.value)}>{crew.matches.map((k) => <option key={k} value={k}>{matchName(k)}</option>)}</select></label>
      </div>
      {row && <p className="mb-0 rounded-xl px-4 py-2 font-bold text-white" style={{ background: colorOf(row) }}>{isRed(row) ? "Red" : "Blue"} bumpers this match</p>}
      <ul className="m-0 grid list-none gap-2 p-0">
        {items.map((i) => {
          const on = done.has(i.id);
          return (
            <li key={i.id}>
              <button type="button" role="checkbox" aria-checked={on} disabled={!crew.can.edit} onClick={() => change({ k: "tick", event: crew.event!.id, match, item: i.id, on: !on })} className={`portal-surface flex min-h-[60px] w-full touch-manipulation items-center gap-3 rounded-2xl border-2 px-4 py-2 text-left ${on ? "border-[#15803d] bg-[color:var(--p-hint-bg)]" : "border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)]"}`}>
                <span aria-hidden className={`grid size-8 shrink-0 place-items-center rounded-lg border-2 text-xl font-bold ${on ? "border-[#15803d] bg-[#15803d] text-white" : "border-[color:var(--p-border-strong)]"}`}>{on ? "✓" : ""}</span>
                <span className="min-w-0"><span className="block break-words font-semibold leading-tight">{i.text}</span>{on && done.get(i.id) && <span className={`text-sm ${muted}`}>{done.get(i.id)}</span>}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {!items.length && <p className={`mb-0 ${muted}`}>The checklist is empty. Add lines in the portal under Competition → Admin → Pit Crew.</p>}
    </>
  );
}

export function BatteriesTab() {
  const { crew, pit, rows, now, token, change, sync, online, last } = useCrew();
  const [open, setOpen] = useState<string | "list" | null>(null);
  const event = pit?.day?.id;
  const saves = useMemo<Saves>(() => ({
    use: async (match, u) => { if (event) await change({ k: "use", event, match, battery: u?.battery ?? null, before: u?.before ?? null, after: u?.after ?? null, trouble: u?.trouble ?? [], note: u?.note ?? null }); },
    battery: async (b) => { await rpc("sct_pit_battery", { p_token: token, p_id: b.id, p_label: b.label, p_status: b.status, p_note: b.note, p_remove: !!b.remove }); await sync(); },
    // These are on the pit screen, not here.
    stream: async () => {}, nexus: async () => {}, clock: async () => {},
  }), [event, change, token, sync]);
  if (!pit) return <p className={`${box} mb-0`}>Batteries need Scout turned on for your account. Ask a Lead.</p>;
  const used = (r: Row) => pit.uses.find((u) => u.event === event && u.match === r.key);
  const line = (r: Row, ask: boolean) => {
    const u = used(r), b = pit.batteries.find((x) => x.id === u?.battery);
    const inner = <><span className="min-w-0 flex-1"><b className="text-lg">{r.name}</b><span className={`block text-sm ${muted}`}>{ask ? (u && (u.after !== null || u.trouble.length || u.note) ? [u.before !== null && `${u.before} V before`, u.after !== null && `${u.after} V after`, ...u.trouble, u.note].filter(Boolean).join(" · ") : "How did it do?") : u?.before != null ? `${u.before} V before` : isRed(r) ? "Red" : "Blue"}</span></span>
      {b ? <span className="flex items-center gap-2 text-lg font-bold"><span aria-hidden className="size-3 rounded-full" style={{ background: DOT[b.status] }} />{b.label}</span> : <span className={crew.can.edit ? "font-bold underline" : muted}>{crew.can.edit ? "Pick one" : "None yet"}</span>}</>;
    return <li key={r.key}>{crew.can.edit ? <button type="button" className={`${box} flex w-full items-center gap-3 !py-3 text-left`} onClick={() => setOpen(r.key)}>{inner}</button> : <div className={`${box} flex items-center gap-3 !py-3`}>{inner}</div>}</li>;
  };
  const left = rows.filter((r) => r.state !== "done" && r.key);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className={head}>Batteries</h2>{crew.can.edit && <Btn className="!min-h-[44px]" disabled={!online} onClick={() => setOpen("list")}>{pit.batteries.length ? "All batteries" : "+ Add batteries"}</Btn>}</div>
      {last?.key && <section><h3 className={`mb-2 font-body ${lbl}`}>Just played</h3><ul className="m-0 list-none p-0">{line(last, true)}</ul></section>}
      <section><h3 className={`mb-2 font-body ${lbl}`}>Coming up</h3>{left.length ? <ul className="m-0 grid list-none gap-2 p-0">{left.map((r) => line(r, false))}</ul> : <p className={`mb-0 ${muted}`}>No more scheduled matches.</p>}</section>
      {open === "list" && <BatteryList pit={pit} rows={rows} now={now} saves={saves} onClose={() => setOpen(null)} />}
      {open && open !== "list" && <MatchBattery match={open} name={rows.find((r) => r.key === open)?.name ?? matchLabel(open)} played={rows.find((r) => r.key === open)?.state === "done"} pit={pit} rows={rows} now={now} saves={saves} onClose={() => setOpen(null)} onList={() => setOpen("list")} />}
    </>
  );
}

export function HistoryTab() {
  const { crew } = useCrew();
  const [area, setArea] = useState<string | null>(null), [q, setQ] = useState(""), [event, setEvent] = useState("");
  const all = crew.problems ?? [], events = [...new Map(all.flatMap((p) => (p.event ? [[p.event, p.eventName ?? ""] as const] : [])))];
  const here = event ? all.filter((p) => p.event === event) : all, bars = byArea(here), most = bars[0]?.all ?? 1;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = here.filter((p) => p.status === "fixed" && (!area || (p.area ?? "No part picked") === area) && words.every((w) => `${p.title} ${p.detail ?? ""} ${p.fix ?? ""} ${p.notes.map((n) => n.body ?? "").join(" ")}`.toLowerCase().includes(w)))
    .sort((a, b) => (b.fixedAt ?? "").localeCompare(a.fixedAt ?? ""));
  if (!bars.length && !event) return <p className={`${box} mb-0`}>Fixed problems end up here, with what fixed them, so you can see what keeps breaking.</p>;
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3"><h2 className={head}>What keeps breaking</h2>
        {events.length > 1 && <label className="min-w-0"><span className="sr-only">Event</span><select className={field} value={event} onChange={(e) => setEvent(e.target.value)}><option value="">All events</option>{events.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>}</div>
      <ul className={`${box} m-0 grid list-none gap-1`}>
        {bars.map((b) => (
          <li key={b.area}><button type="button" aria-pressed={area === b.area} onClick={() => setArea(area === b.area ? null : b.area)} className={`grid min-h-[44px] w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-lg px-2 py-1 text-left ${area === b.area ? "bg-[color:var(--p-hint-bg)]" : ""}`}>
            <span className="truncate font-semibold">{b.area}</span><span className="text-sm tabular-nums">{b.all} {b.all === 1 ? "problem" : "problems"}{b.open ? `, ${b.open} open` : ""}</span>
            <span aria-hidden className="col-span-2 block h-2 rounded-full bg-[color:var(--p-border)]"><span className="block h-2 rounded-full bg-[color:var(--p-accent)]" style={{ width: `${(b.all / most) * 100}%` }} /></span>
          </button></li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className={head}>{area ? `Fixed: ${area}` : "Fixed"}</h2>{area && <Btn className="!min-h-[44px]" onClick={() => setArea(null)}>Show all</Btn>}</div>
      <input className={field} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search problems and fixes" aria-label="Search problems and fixes" />
      <ul className="m-0 grid list-none gap-3 p-0">{list.slice(0, 60).map((p) => <li key={p.id}><Card p={p} /></li>)}</ul>
      {!list.length && <p className={`mb-0 ${muted}`}>Nothing fixed{q || area ? " that matches" : " yet"}.</p>}
    </>
  );
}

/** The small pit screen: our match, queue times and the battery, to look at only. */
export function MatchesTab() {
  const { pit, live, now, next, rows } = useCrew();
  if (!pit) return <p className={`${box} mb-0`}>Match times show here for members who use Competition.</p>;
  if (!pit.day || !rows.length) return <p className={`${box} mb-0`}>{pit.day ? "Our matches aren't in yet." : "There's no event right now."}</p>;
  const battery = next && pit.batteries.find((b) => b.id === pit.uses.find((u) => u.event === pit.day!.id && u.match === next.key)?.battery);
  return (
    <>
      <MatchDayView day={pit.day} live={live} now={now} pitLink={false} />
      <div className="grid grid-cols-2 gap-3">
        <div className={box}><div className={lbl}>Robot</div><b className="text-lg">{pit.problems ? `${pit.problems} open ${pit.problems === 1 ? "problem" : "problems"}` : "No open problems"}</b></div>
        <div className={box}><div className={lbl}>Battery{next ? ` for ${next.name}` : ""}</div><b className="text-lg">{battery?.label ?? "Not picked"}</b></div>
      </div>
      {pit.day.stream && <Note><a href={pit.day.stream} target="_blank" rel="noreferrer" className="font-bold underline">Watch the live stream</a></Note>}
    </>
  );
}
