"use client";
// What's inside each widget. The same pieces make up custom widgets: a block is one of these with its own settings.
import Link from "next/link";
import { useEffect, useState } from "react";
import { chime, rpc } from "@/lib/dashboard-client";
import {
  amount, blockOk, chartKey, CHARTS, clockTime, countKey, EVENTS, LISTS, lookFor, NUMS, appName, needsOf, safeHref, uid, whenText,
  type Block, type Cfg, type ChartData, type EventsData, type Item, type MeetData, type TimerValue, type WaitRow,
} from "@/lib/dashboard";
import { partsOf } from "@/lib/countdown";
import { SUBTEAMS } from "@/lib/profile";
import { toast } from "@/app/portal/inventory/_components/ui";
import { celebratePunch, type PunchAnswer } from "@/lib/celebrate";
import dynamic from "next/dynamic";
import { useDash, useNow } from "./ctx";
import { dim, Gate, Meter, press, Row, Rows, scroll, solid, upcoming, useSource } from "./parts";
import Big from "./Big";
import Chart from "./Chart";
import { BatteryBoard, EventSoFar, NextMatch, Polls, ScoutingProgress, Season, Shouts, Trip } from "./live";

// Brings the scouting math with it, so it loads only where it's used.
const Compare = dynamic(() => import("./Compare"), { ssr: false });

const today = (now: number) => new Date(now).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
function dueText(due: string | null, now: number): { text: string; late: boolean } | null {
  if (!due) return null;
  const n = days(today(now), due);
  return { late: n < 0, text: n < -1 ? `${-n} days late` : n === -1 ? "1 day late" : n === 0 ? "Due today" : n === 1 ? "Due tomorrow" : `Due ${new Date(`${due}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...(n < 7 ? { weekday: "short" } : { month: "short", day: "numeric" }) })}` };
}

// ------------------------------------------------------------------ events
function Events({ count }: { count?: number }) {
  const s = useSource<EventsData>(EVENTS), now = useNow(60_000);
  const list = s.v ? upcoming(s.v, now).slice(0, count ?? 12) : [];
  return <Gate of={s} empty={!list.length && "Nothing on the calendar soon."}>{() => (
    <Rows>{list.map((e) => <Row key={e.id + e.start} href="/portal/calendar" title={e.title} note={<>{whenText(e.start, e.allDay, now)}{e.location ? ` · ${e.location}` : ""}</>} />)}</Rows>
  )}</Gate>;
}

function Meet() {
  const s = useSource<MeetData>("meet"), now = useNow(20_000);
  const { again } = useDash();
  const [busy, setBusy] = useState(false);
  const run = async (fn: string, args: Record<string, unknown>, said: string) => {
    setBusy(true);
    try {
      const r = await rpc<PunchAnswer>(fn, args);
      if (fn === "att_check") celebratePunch(args.p_action as "in" | "out", r);
      toast({ text: said }); await again(["meet", "deck", "hours"]);
    } catch (e) { toast({ text: (e as Error).message, bad: true }); }
    setBusy(false);
  };
  return <Gate of={s}>{(d) => {
    const next = upcoming(d, now, 21).find((e) => Date.parse(e.end) > now), w = d.win;
    const open = !!w && Date.parse(w.opens_at) <= now && now <= Date.parse(w.closes_at);
    const occ = next && (next.occ || new Date(next.start).toISOString());
    const away = next && d.away.find((a) => (a.event === next.id && a.occ && Date.parse(a.occ) === Date.parse(occ!)) || (a.from && a.to && a.from <= today(Date.parse(next.start)) && a.to >= today(Date.parse(next.start))));
    return (
      <div className="flex h-full flex-col gap-[0.5em]">
        {next ? <div className="min-w-0"><b className="block leading-snug">{next.title}</b><span className={dim}>{Date.parse(next.start) <= now ? `On now, until ${clockTime(next.end)}` : whenText(next.start, false, now)}{next.location ? ` · ${next.location}` : ""}</span></div>
          : <p className={`m-0! ${dim}`}>No meeting in the next 3 weeks.</p>}
        {d.use && (
          <div className="mt-auto flex flex-wrap items-center gap-[0.5em]">
            {d.open ? <><span className="rounded-full bg-[#15803d] px-[0.7em] py-[0.2em] font-bold text-white">● {d.open.kind === "meeting" ? "On deck" : "Tracking"} since {clockTime(d.open.at)}</span>
              <button type="button" disabled={busy} className={press} onClick={() => run("att_check", { p_action: "out", p_online: false }, "Checked out.")}>{d.open.kind === "meeting" ? "Check out" : "Stop"}</button></>
              : open ? (d.kiosk ? <span className="font-semibold">Scan the kiosk to check in</span>
                : <button type="button" disabled={busy} className="rounded-lg bg-[#15803d] px-[1em] py-[0.45em] font-bold text-white hover:bg-[#126b33] disabled:opacity-60" onClick={() => run("att_check", { p_action: "in", p_online: false }, "You're checked in.")}>Check in</button>)
                : next && away?.occ ? <><span className="font-semibold">You said you can&apos;t make it</span><button type="button" disabled={busy} className={press} onClick={() => run("dash_away", { p_event: next.id, p_occ: occ, p_on: false }, "See you there.")}>I can come</button></>
                  : next && away ? <span className="font-semibold">You&apos;re away that day</span>
                    : next && <button type="button" disabled={busy} className={press} onClick={() => run("dash_away", { p_event: next.id, p_occ: occ, p_on: true }, "Marked as away.")}>Can&apos;t make it</button>}
          </div>
        )}
      </div>
    );
  }}</Gate>;
}

// ------------------------------------------------------------------ lists
function MyTasks({ count }: { count?: number }) {
  const s = useSource<{ id: string; n: number; t: string; due: string | null }[]>("tasks"), now = useNow(60_000);
  const { tickTask } = useDash();
  // Finished ones stay, crossed out, until the page loads again, so a wrong tap can be taken back.
  const [did, setDid] = useState<Record<string, { t: string; n: number; how: string }>>({});
  const [busy, setBusy] = useState("");
  const tick = async (x: { id: string; n: number; t: string }, on: boolean) => {
    setBusy(x.id);
    const how = await tickTask(x.id, on);
    if (how) setDid((d) => { const c = { ...d }; if (on) c[x.id] = { t: x.t, n: x.n, how }; else delete c[x.id]; return c; });
    setBusy("");
  };
  return <Gate of={s} empty={!s.v?.length && "Nothing on your list."}>{(list) => (
    <Rows>{list.slice(0, count ?? 25).map((x) => {
      const d = did[x.id], due = dueText(x.due, now);
      return (
        <li key={x.id} className="flex items-start gap-[0.6em] py-[0.45em]">
          <input type="checkbox" checked={!!d} disabled={busy === x.id} onChange={(e) => tick(x, e.target.checked)} aria-label={`Done: ${x.t}`} className="mt-[0.2em] size-[1.15em] shrink-0 accent-[#15803d]" />
          <Link href={`/portal/tasks/t/${x.n}`} prefetch={false} className="min-w-0 flex-1 text-[color:var(--p-text)]! no-underline hover:underline">
            <span className={`block break-words font-medium leading-snug [overflow-wrap:anywhere] ${d ? "line-through opacity-60" : ""}`}>{x.t}</span>
            {d?.how === "review" ? <span className={`text-[0.88em] ${dim}`}>Sent to be checked</span> : !d && due && <span className={`text-[0.88em] ${due.late ? "font-semibold text-[color:var(--p-error-text)]" : dim}`}>{due.text}</span>}
          </Link>
        </li>
      );
    })}</Rows>
  )}</Gate>;
}
const PUR: Record<string, string> = { draft: "Draft, not sent yet", submitted: "Waiting for approval", approved: "Approved", ordered: "Ordered", received: "Arrived", reimbursed: "Paid back", declined: "Not approved", gifted: "Gifted" };

function List({ src, count }: { src?: string; count?: number }) {
  if (src === "events") return <Events count={count} />;
  if (src === "tasks") return <MyTasks count={count} />;
  return <Simple src={src ?? ""} count={count} />;
}
interface AnyRow { t: string; d?: string; due?: string | null; href?: string; id?: string; status?: string; note?: string; taken?: boolean; at?: string; online?: boolean; n?: number; unit?: string; out?: boolean; started?: boolean; must?: boolean; got?: number; of?: number }
const NONE: Record<string, string> = { training: "All caught up.", buys: "No purchases in progress.", orders: "Everything has arrived.", help: "Nobody's stuck right now.", deck: "Nobody's checked in.", low: "Everything's stocked." };
function Simple({ src, count }: { src: string; count?: number }) {
  const s = useSource<AnyRow[]>(src), now = useNow(60_000);
  return <Gate of={s} empty={!s.v?.length && (NONE[src] ?? "Nothing here.")}>{(all) => {
    const list = all.slice(0, count ?? 40), more = all.length - list.length;
    return (
      <>
        {src === "deck" && <p className="m-0! font-semibold">{all.length} {all.length === 1 ? "person" : "people"}</p>}
        <Rows>{list.map((x, i) => {
          const due = src === "training" || src === "orders" || (src === "buys" && x.status === "ordered") ? dueText(x.due ?? null, now) : null;
          switch (src) {
            case "training": return <Row key={i} href={x.href} title={x.t} note={due?.text ?? (x.started ? "Started" : x.must ? "Required" : "When you have time")} late={due?.late} />;
            case "buys": return <Row key={i} href={`/portal/purchases/${x.id}`} title={x.t} note={`${PUR[x.status ?? ""] ?? x.status}${due && !due.late ? `, ${due.text.replace("Due", "due").toLowerCase()}` : ""}`} />;
            case "orders": return <Row key={i} href={`/portal/purchases/${x.id}`} title={x.t} late={due?.late}
              note={[x.d, x.got ? `${x.got} of ${x.of} received` : "Not received yet", due && (due.late ? due.text : due.text.replace("Due", "Expected"))].filter(Boolean).join(" · ")} />;
            case "help": return <Row key={i} href={x.href} title={x.t} note={<>{x.d}{x.note ? `: ${x.note}` : ""}</>} right={x.taken && <span className={`shrink-0 text-[0.88em] ${dim}`}>Someone&apos;s on it</span>} />;
            case "deck": return <Row key={i} title={x.t} note={`Since ${clockTime(x.at!)}${x.online ? ", online" : ""}`} dot="#15803d" />;
            case "low": return <Row key={i} href={x.href} title={x.t} note={x.out ? "Out" : `${x.n} left`} late={x.out} />;
            default: return <Row key={i} href={x.href} title={x.t} note={x.d} />;
          }
        })}</Rows>
        {more > 0 && <p className={`m-0! pt-1 ${dim}`}>and {more} more</p>}
      </>
    );
  }}</Gate>;
}
function Wait() {
  const s = useSource<WaitRow[]>("wait");
  return <Gate of={s} empty={!s.v?.length && "Nothing is waiting on you."}>{(l) => (
    <Rows>{l.map((x, i) => <Row key={i} href={x.href} title={x.t} note={x.d} late={x.l === 2} dot={x.l === 2 ? "#dc2626" : x.l === 1 ? "#d97706" : "#94a3b8"} right={<span className="shrink-0 font-semibold text-[color:var(--p-accent)]">{x.go} →</span>} />)}</Rows>
  )}</Gate>;
}
function Boards() {
  const s = useSource<{ id: string; t: string; href: string; color: string; done: number; all: number }[]>("boards");
  return <Gate of={s} empty={!s.v?.length && "No boards yet."}>{(l) => (
    <ul className="m-0! grid gap-[0.6em]">{l.map((b) => (
      <li key={b.id}><Link href={b.href} prefetch={false} className="block text-[color:var(--p-text)]! no-underline hover:underline">
        <Meter label={b.t} value={b.done} goal={b.all} color={b.color} /></Link></li>
    ))}</ul>
  )}</Gate>;
}

// ------------------------------------------------------------------ numbers
function Num({ cfg }: { cfg: Cfg }) {
  const n = NUMS[cfg.src ?? ""], s = useSource<number>(`num|${cfg.src}`);
  return <Gate of={s}>{(v) => <p className="m-0! flex flex-wrap items-baseline gap-x-[0.5em] leading-tight"><b className="font-display text-[2.3em] leading-none tabular-nums">{amount(v, n?.money)}</b><span className={dim}>{cfg.label || n?.short}</span></p>}</Gate>;
}
function Bar({ cfg }: { cfg: Cfg }) {
  const n = NUMS[cfg.src ?? ""], s = useSource<number>(`num|${cfg.src}`);
  return <Gate of={s}>{(v) => <Meter label={cfg.label || n?.label || ""} value={v} goal={cfg.goal ?? 10} money={n?.money} />}</Gate>;
}
function Hours({ cfg }: { cfg: Cfg }) {
  const s = useSource<{ season: number; week: number }>("hours");
  return <Gate of={s}>{(v) => (
    <div className="flex h-full flex-col [justify-content:safe_center] gap-[0.6em]">
      <div className="flex flex-wrap gap-x-[0.9em] gap-y-1">
        {([[v.week, "this week"], [v.season, "season"]] as const).map(([n, l]) => <div key={l}><b className="block font-display text-[2em] leading-none tabular-nums">{amount(n)}</b><span className={dim}>{l}</span></div>)}
      </div>
      {!!cfg.goal && <Meter label="Goal" value={v.season} goal={cfg.goal} />}
    </div>
  )}</Gate>;
}
function Graph({ cfg, table, name }: { cfg: Cfg; table: boolean; name: string }) {
  const s = useSource<ChartData>(chartKey(cfg));
  return <Gate of={s}>{(d) => <Chart data={cfg.metric === "subteam_hours" ? { ...d, x: d.x.map((x) => SUBTEAMS.find((t) => t.toLowerCase() === x) ?? x) } : d} cfg={cfg} table={table} name={name} />}</Gate>;
}

// ------------------------------------------------------------------ time
function Countdown({ cfg, block, title }: { cfg: Cfg; block?: boolean; title?: string }) {
  const key = countKey(cfg), s = useSource<{ title: string; at: string | null; all_day: boolean }>(key);
  const at = key ? s.v?.at ?? null : cfg.at ?? null, now = useNow(1000, !!at), look = lookFor(block ? "count" : "cd", cfg, block);
  if (key && s.wait) return <Gate of={s}>{() => null}</Gate>;
  if (!at) return <p className={`m-0! ${dim}`}>{key ? (s.v ? "This event was called off." : "This event isn't on your calendar.") : "Pick a date in Edit."}</p>;
  const end = Date.parse(at), allDay = !!s.v?.all_day, event = s.v?.title, name = look.text ?? (cfg.label || title || event || "Countdown");
  // Says which event it is when nothing else on the widget does.
  return <Big look={look} name={name} at={end} now={now} allDay={allDay} words={end <= now ? "It's time!" : undefined} flow={block}
    note={`${event && look.name === "none" && event !== title ? `${event} · ` : ""}${whenText(at, allDay, now)}`} />;
}

const rung = new Set<string>();
function Timer({ cfg, item, k, block }: { cfg: Cfg; item: Item; k: string; block?: boolean }) {
  const look = lookFor("timer", cfg, block);
  const { state, put, runs, sound, team, skew, tv } = useDash();
  const v = (state.get(`${item.id}|${k}`) ?? null) as TimerValue | null;
  const up = cfg.mode === "up", dur = cfg.secs ?? 600;
  const running = !!(up ? v?.from : v?.end), now = useNow(500, running);
  const [busy, setBusy] = useState(false);
  const end = v?.end ? Date.parse(v.end) : 0;
  const left = up ? (v?.base ?? 0) + (v?.from ? Math.max(0, (now - Date.parse(v.from)) / 1000) : 0) : running ? (end - now) / 1000 : v?.left ?? dur;
  const done = !up && running && left <= 0;

  // Rings once, only on a screen that was open when it ran out.
  useEffect(() => {
    if (up || !end) return;
    const id = `${item.id}|${k}|${end}`, ms = end - (Date.now() + skew);
    if (ms <= 0 || ms > 2 ** 31 - 1) return;
    const t = setTimeout(() => { if (!rung.has(id)) { rung.add(id); if (sound) chime(); toast({ text: `Time's up: ${cfg.title || cfg.label || item.cfg.name || "Timer"}` }); } }, ms);
    return () => clearTimeout(t);
  }, [up, end, skew, sound, item.id, item.cfg.name, k, cfg.title, cfg.label]);

  const save = async (x: TimerValue | null) => { setBusy(true); await put(item.id, k, x); setBusy(false); };
  const iso = (ms: number) => new Date(ms).toISOString(), clock = () => Date.now() + skew;
  const start = () => save(up ? { from: iso(clock()), base: v?.base ?? 0 } : { end: iso(clock() + (v?.left ?? dur) * 1000) });
  const pause = () => save(up ? { from: null, base: Math.round(left) } : { end: null, left: Math.max(1, Math.round((end - clock()) / 1000)) });
  const add = (s: number) => save(running ? { end: iso(end + s * 1000) } : { end: null, left: Math.max(60, (v?.left ?? dur) + s) });
  return (
    <div className={`flex flex-col gap-[0.5em] ${block ? "" : "h-full"}`} style={{ alignItems: ["flex-start", "center", "flex-end"][look.pos % 3] }}>
      <div className="min-h-0 w-full flex-1"><Big look={look} name={look.text ?? (cfg.label || cfg.title || null)} parts={partsOf(up ? Math.floor(left) : Math.ceil(left), look.style === "clock")} words={done ? "Time's up" : undefined} alert={done} flow={block} /></div>
      {runs ? (
        <div className="flex flex-wrap gap-[0.4em]">
          {done ? <button type="button" disabled={busy} className={solid} onClick={() => save(null)}>Reset</button> : (
            <>
              <button type="button" disabled={busy} className={solid} onClick={running ? pause : start}>{running ? "Pause" : v ? "Go on" : "Start"}</button>
              {!up && <button type="button" disabled={busy} className={press} onClick={() => add(300)}>+5 min</button>}
              {v && <button type="button" disabled={busy} className={press} onClick={() => save(null)}>Reset</button>}
            </>
          )}
        </div>
        ) : (team || tv) && !v && <span className={dim}>Not started</span>}
    </div>
  );
}

// ------------------------------------------------------------------ to-dos, notes, buttons
function Checklist({ cfg, item, pre, onAdd }: { cfg: Cfg; item: Item; pre: string; onAdd?: (list: NonNullable<Cfg["list"]>) => void }) {
  const { state, put, team, runs, editing } = useDash();
  const [text, setText] = useState("");
  const list = cfg.list ?? [], key = (id: string) => `c:${pre}${id}`, on = (id: string) => state.get(`${item.id}|${key(id)}`) === true;
  const n = list.filter((x) => on(x.id)).length;
  return (
    <div className="grid content-start gap-[0.3em]">
      {!list.length && !onAdd && <p className={`m-0! ${dim}`}>Nothing on this list yet.</p>}
      <ul className="m-0!">{list.map((x) => (
        <li key={x.id} className="group flex items-start gap-[0.6em] py-[0.3em]">
          <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-[0.6em]">
            <input type="checkbox" checked={on(x.id)} onChange={(e) => put(item.id, key(x.id), e.target.checked || null)} className="mt-[0.2em] size-[1.15em] shrink-0 accent-[#15803d]" />
            <span className={`min-w-0 leading-snug [overflow-wrap:anywhere] ${on(x.id) ? "line-through opacity-60" : ""}`}>{x.t}</span>
          </label>
          {onAdd && <button type="button" aria-label={`Remove ${x.t}`} onClick={() => { onAdd(list.filter((y) => y.id !== x.id)); if (on(x.id)) put(item.id, key(x.id), null); }} className={`-my-1 shrink-0 px-1.5 text-[1.2em] leading-normal ${dim}`}>×</button>}
        </li>
      ))}</ul>
      {onAdd && !editing && list.length < 60 && (
        <form onSubmit={(e) => { e.preventDefault(); if (!text.trim()) return; onAdd([...list, { id: uid(), t: text.trim().slice(0, 200) }]); setText(""); }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add something" aria-label="Add to this list" maxLength={200} className="w-full rounded-md border border-[color:var(--p-border)] bg-[color:var(--p-input-bg)] px-2 py-[0.35em] text-[max(1em,16px)] text-[color:var(--p-text)] md:text-[1em]" />
        </form>
      )}
      {n > 0 && (runs || !team) && <button type="button" className={`w-fit text-[0.9em] font-semibold text-[color:var(--p-accent)] underline`} onClick={() => list.filter((x) => on(x.id)).forEach((x) => put(item.id, key(x.id), null))}>Untick all ({n})</button>}
    </div>
  );
}
function Note({ item }: { item: Item }) {
  const { state, put, team } = useDash();
  const saved = (state.get(`${item.id}|note`) as string | undefined) ?? "";
  const [text, setText] = useState<string | null>(null);
  if (team) return <p className="m-0! whitespace-pre-wrap [overflow-wrap:anywhere]">{item.cfg.text || <span className={dim}>Nothing written yet.</span>}</p>;
  return <textarea value={text ?? saved} onChange={(e) => setText(e.target.value)} onBlur={async () => { if (text === null || text === saved) return; if (await put(item.id, "note", text.trim() ? text : null)) setText(null); }}
    placeholder="Write anything here. It saves by itself." aria-label={item.cfg.title || "Note"} maxLength={4000}
    className="block h-full min-h-[3em] w-full resize-none border-0 bg-transparent p-0 text-[max(1em,16px)] text-[color:var(--p-text)] outline-none placeholder:text-[color:var(--p-text-faint)] md:text-[1em]" />;
}
function Buttons({ cfg, item }: { cfg: Cfg; item: Item }) {
  const { press: go, data } = useDash();
  const meet = data.meet as MeetData | null | undefined;
  return (
    <div className="flex flex-wrap content-start gap-[0.5em]">
      {(cfg.buttons ?? []).map((b, i) => {
        const href = b.do === "link" ? safeHref(b.href) : b.do === "parts" ? "/portal/purchases/new" : null;
        const cls = `${press} inline-flex items-center text-[color:var(--p-accent)]! no-underline`;
        if (href?.startsWith("/")) return <Link key={i} href={href} prefetch={false} className={cls}>{b.t}</Link>;
        if (href) return <a key={i} href={href} target="_blank" rel="noopener noreferrer" className={cls}>{b.t}<span aria-hidden className="ml-1">↗</span></a>;
        if (b.do === "link") return <span key={i} className={`${cls} opacity-50`}>{b.t}</span>;
        return <button key={i} type="button" className={cls} onClick={() => go(b, item)}>{b.do === "checkin" && meet?.open ? "Check out" : b.t}</button>;
      })}
      {!cfg.buttons?.length && <p className={`m-0! ${dim}`}>No buttons yet.</p>}
    </div>
  );
}
function News({ cfg }: { cfg: Cfg }) {
  const now = useNow(60_000);
  const over = cfg.until && Date.parse(cfg.until) < now;
  if (!cfg.text?.trim()) return <p className={`m-0! ${dim}`}>Nothing announced.</p>;
  return <div>{cfg.urgent && !over && <span className="mb-1 inline-block rounded bg-[#b91c1c] px-[0.6em] py-[0.1em] text-[0.85em] font-bold text-white">Important</span>}
    <p className="m-0! whitespace-pre-wrap text-[1.1em] leading-snug [overflow-wrap:anywhere]">{over ? <span className={dim}>This announcement has ended.</span> : cfg.text}</p></div>;
}

// ------------------------------------------------------------------ custom widgets
/** The number an alert watches went past its limit. */
export function useAlarm(item: Item): string | null {
  const { data } = useDash();
  const a = item.type === "custom" ? item.cfg.alert : null;
  if (!a?.screen) return null;
  const v = data[`num|${a.src}`], lim = Number(a.val), n = NUMS[a.src];
  if (typeof v !== "number" || !n || a.val === "" || !Number.isFinite(lim) || !(a.op === "below" ? v < lim : v > lim)) return null;
  return `${amount(v, n.money)} ${n.short}, ${a.op} ${amount(lim, n.money)}`;
}
function BlockView({ b, item, table }: { b: Block; item: Item; table: boolean }) {
  const { patch, team } = useDash();
  switch (b.type) {
    case "num": return <Num cfg={b} />;
    case "bar": return <Bar cfg={b} />;
    case "chart": return <div><p className="m-0! mb-1 font-medium">{b.label || CHARTS[b.metric ?? ""]?.label}</p><div className="h-[12em]"><Graph cfg={b} table={table} name={b.label || CHARTS[b.metric ?? ""]?.label || ""} /></div></div>;
    case "list": return <div><p className="m-0! font-semibold">{b.label || LISTS[b.src ?? ""]?.label}</p><List src={b.src} count={b.count ?? 3} /></div>;
    case "check": return <div>{b.label && <p className="m-0! font-semibold">{b.label}</p>}<Checklist cfg={b} item={item} pre={`${b.id}:`}
      onAdd={team ? undefined : (list) => patch(item.id, { blocks: item.cfg.blocks?.map((x) => (x.id === b.id ? { ...x, list } : x)) })} /></div>;
    case "count": return <Countdown cfg={b} block />;
    case "timer": return <Timer cfg={b} item={item} k={`t:${b.id}`} block />;
    case "btns": return <Buttons cfg={b} item={item} />;
    case "text": return <p className="m-0! whitespace-pre-wrap [overflow-wrap:anywhere]">{b.text || <span className={dim}>Empty text.</span>}</p>;
  }
}

export default function WidgetBody({ item, table }: { item: Item; table: boolean }) {
  const { ok, patch, team } = useDash();
  const c = item.cfg;
  const inner = () => {
    // A widget for an app this person can't open says which one, instead of looking broken.
    const lack = item.type === "custom" ? null : needsOf(item).find((n) => !ok.has(n));
    if (lack) return <p className={`m-0! ${dim}`}>Needs {appName(lack)}, which isn&apos;t open to you.</p>;
    switch (item.type) {
      case "cd": return <Countdown cfg={c} title={c.title?.trim()} />;
      case "timer": return <Timer cfg={c} item={item} k="t:main" />;
      case "btns": return <Buttons cfg={c} item={item} />;
      case "note": return <Note item={item} />;
      case "chart": return <Graph cfg={c} table={table} name={c.title || CHARTS[c.metric ?? "my_hours"]?.label || "Graph"} />;
      case "wait": return <Wait />;
      case "meet": return <Meet />;
      case "hours": return <Hours cfg={c} />;
      case "boards": return <Boards />;
      case "events": case "tasks": case "training": case "buys": case "orders": case "help": case "deck": case "low": return <List src={item.type} />;
      case "news": return <News cfg={c} />;
      case "todo": return <Checklist cfg={c} item={item} pre="" onAdd={team ? undefined : (list) => patch(item.id, { list })} />;
      case "match": return <NextMatch />;
      case "sofar": return <EventSoFar />;
      case "scouted": return <ScoutingProgress />;
      case "batteries": return <BatteryBoard />;
      case "compare": return <Compare item={item} table={table} />;
      case "poll": return <Polls cfg={c} />;
      case "shouts": return <Shouts />;
      case "season": return <Season cfg={c} />;
      case "trip": return <Trip cfg={c} />;
      case "custom": {
        const blocks = (c.blocks ?? []).filter((b) => blockOk(b, ok));
        return <div className="grid gap-[0.8em]">{blocks.map((b) => <BlockView key={b.id} b={b} item={item} table={table} />)}{!blocks.length && <p className={`m-0! ${dim}`}>Nothing in here yet.</p>}</div>;
      }
      default: return <p className={`m-0! ${dim}`}>This widget is from a newer version. Reload the page.</p>;
    }
  };
  // A graph and a big time fit their box, so they never scroll.
  return <div className={["chart", "compare", "cd", "timer", "season"].includes(item.type) ? "h-full min-h-0" : scroll}>{inner()}</div>;
}
export const hasGraph = (i: Item) => i.type === "chart" || i.type === "compare" || !!i.cfg.blocks?.some((b) => b.type === "chart");
/** Where a widget's title leads. */
export const homeOf = (i: Item): string | null => ({ tasks: "/portal/tasks", training: "/portal/training", meet: "/portal/attendance", hours: "/portal/attendance", buys: "/portal/purchases", orders: "/portal/purchases", events: "/portal/calendar", boards: "/portal/tasks/boards", help: "/portal/tasks/blocked", deck: "/portal/attendance", low: "/portal/inventory/parts", match: "/portal/scouting", sofar: "/portal/scouting", scouted: "/portal/scouting", compare: "/portal/scouting/dashboard", batteries: "/pit" } as Record<string, string>)[i.type] ?? null;
