"use client";
// What a task can have besides the basics: repeating, training it asks for, parts from Inventory, a team
// event's checklist, commits, a template made from it and a printed card.
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { partHref, SITE_ORIGIN } from "@/lib/inventory";
import { qrSvgPath } from "@/lib/qr";
import { repeatText, taskHref, tsk, type Board, type EventOption, type Need, type PartOption, type Repeat, type TaskDetail } from "@/lib/tasks";
import { rpc } from "@/lib/tasks-client";
import { bigBtn, btnCta, btnGhost, inputCls, lbl, Loading, short, Sheet } from "./bits";
import { useTasks } from "./shell";

const linkBtn = "text-xs font-semibold text-[color:var(--p-accent)] hover:underline";
const quiet = "text-[color:var(--t-muted)]";
const num = (n: number) => String(Number(n));
export const eventDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Chicago" });
type What = "repeat" | "training" | "part" | "event" | "template";

/** Rows for what's set, and a line of links for what isn't. */
export function MoreRows({ t, b, runs, Row }: { t: TaskDetail; b: Board; runs: boolean; Row: (p: { label: string; children: ReactNode }) => ReactNode }) {
  const { boot, uid, person, can, run } = useTasks();
  const [sheet, setSheet] = useState<What | null>(null);
  const live = !b.archived, open = (w: What) => () => setSheet(w);
  const needs = t.needs ?? [], parts = t.parts ?? [], missing = t.missing ?? {};
  const change = (w: What) => runs && live && <button type="button" onClick={open(w)} className={linkBtn}>Change</button>;
  const short1 = t.who.filter((id) => missing[id]);
  const add: [What, string][] = [];
  if (live && runs && !t.closed_at) {
    if (!t.repeat && !t.parent) add.push(["repeat", "repeat"]);
    if (!needs.length) add.push(["training", "training needed"]);
    if (!t.event) add.push(["event", "event"]);
  }
  if (live && t.works && !parts.length) add.push(["part", "part"]);
  const templates = live && (b.manages || (runs && can("boards")));
  return (
    <>
      {t.repeat && <Row label="Repeats">{repeatText(t.repeat)}<span className={quiet}>· the next one is added when this is done</span>{change("repeat")}</Row>}
      {needs.length > 0 && (
        <Row label="Training">
          {needs.map((x) => x.slug ? <Link key={x.name} href={`/portal/training/m/${x.slug}`} className="font-semibold">{x.name}</Link> : <span key={x.name} className="font-semibold">🏅 {x.name}</span>)}{change("training")}
          {short1.map((id) => <span key={id} className="basis-full font-semibold text-[color:var(--t-soon)]">⚠ {id === uid ? "You haven't" : `${short(person(id)?.name)} hasn't`} got {missing[id]!.join(" or ")} yet.{id === uid ? " Ask a mentor before you start." : ""}</span>)}
          {!t.who.length && missing[uid] && !runs && <span className="basis-full font-semibold text-[color:var(--t-soon)]">⚠ You don&apos;t have {missing[uid]!.join(" or ")} yet. Ask a mentor before you take this.</span>}
        </Row>
      )}
      {parts.length > 0 && (
        <Row label="Parts">
          <ul className="grid basis-full gap-1">
            {parts.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-2">
                <b className="font-mono">{num(p.qty)}×</b><Link href={partHref(p.code)} className="min-w-0 break-words font-semibold">{p.ipn ?? p.code} {p.name}</Link>
                {p.free !== null && Number(p.free) < Number(p.qty) && !t.closed_at && <span className="text-xs font-semibold text-[color:var(--t-late)]">only {num(p.free)} free</span>}
                {t.works && live && <button type="button" onClick={() => run("tsk_set_part", { p_task: t.id, p_part: p.id })} aria-label={`Take off ${p.name}`} className="px-1">×</button>}
              </li>
            ))}
          </ul>
          {t.works && live && <button type="button" onClick={open("part")} className={linkBtn}>+ part</button>}
        </Row>
      )}
      {t.event && <Row label="Event"><Link href={`/portal/events/${t.event.id}`} className="font-semibold">{t.event.title}</Link><span className={quiet}>· {eventDay(t.event.at)}</span>{change("event")}</Row>}
      <Row label="More">
        {add.map(([w, l]) => <button key={w} type="button" onClick={open(w)} className={linkBtn}>+ {l}</button>)}
        {templates && <button type="button" onClick={open("template")} className={linkBtn}>Save as template</button>}
        <button type="button" onClick={() => printCard(t, b, t.who.map((id) => short(person(id)?.name)).join(", "))} className={linkBtn}>Print card</button>
      </Row>
      {sheet === "repeat" && <RepeatSheet t={t} onClose={() => setSheet(null)} />}
      {sheet === "training" && <TrainingSheet t={t} onClose={() => setSheet(null)} />}
      {sheet === "part" && <PartSheet t={t} onClose={() => setSheet(null)} />}
      {sheet === "event" && <EventSheet t={t} onClose={() => setSheet(null)} />}
      {sheet === "template" && <TemplateSheet t={t} b={b} team={boot.perms.includes("boards")} onClose={() => setSheet(null)} />}
    </>
  );
}

export function Commits({ t }: { t: TaskDetail }) {
  if (!t.commits?.length) return null;
  return (
    <section className="mt-4"><h2 className={`mb-1.5 font-body ${lbl}`}>Commits</h2>
      <ul className="grid gap-1 text-[13px]">{t.commits.map((c) => <li key={c.sha} className="break-words"><a href={c.url} target="_blank" rel="noopener noreferrer" className="font-mono text-xs">{c.sha.slice(0, 7)}</a> {c.message.split("\n")[0]} <span className={`text-xs ${quiet}`}>· {c.author || "someone"} in {c.repo}, {eventDay(c.at)}</span></li>)}</ul>
    </section>
  );
}

function RepeatSheet({ t, onClose }: { t: TaskDetail; onClose: () => void }) {
  const { run } = useTasks();
  const [n, setN] = useState(String(t.repeat?.n ?? 1));
  const [every, setEvery] = useState<Repeat["every"]>(t.repeat?.every ?? "week");
  const save = async (r: Repeat | null) => { if ((await run("tsk_set_repeat", { p_task: t.id, p_repeat: r }, r ? `${repeatText(r)}.` : "It won't repeat.")) !== undefined) onClose(); };
  return (
    <Sheet title="Repeat this task" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save({ every, n: Number(n) }); }} className="grid gap-4 text-sm">
        <div className="flex items-center gap-2"><b>Every</b>
          <input type="number" min={1} max={52} required value={n} onChange={(e) => setN(e.target.value)} aria-label="How many" className={`${inputCls} !w-20`} />
          <select value={every} onChange={(e) => setEvery(e.target.value as Repeat["every"])} aria-label="Days, weeks or months" className={inputCls}><option value="day">day{n !== "1" && "s"}</option><option value="week">week{n !== "1" && "s"}</option><option value="month">month{n !== "1" && "s"}</option></select></div>
        <p className={quiet}>When it&apos;s finished, a new one is added with the same people, checklist and subtasks. Its due date is counted from {t.due ? "this one's due date" : "the day it's finished"}.</p>
        <button className={`${btnCta} ${bigBtn}`}>Save</button>
        {t.repeat && <button type="button" onClick={() => save(null)} className={btnGhost}>Stop repeating</button>}
      </form>
    </Sheet>
  );
}

/** Loads once when a sheet opens. */
function useOnce<T>(fn: string, args?: Record<string, unknown>) {
  const [v, setV] = useState<{ data?: T; error?: string }>({});
  const [a] = useState(args);
  useEffect(() => { let on = true; rpc<T>(fn, a).then((data) => on && setV({ data })).catch((e) => on && setV({ error: e instanceof Error ? e.message : "Couldn't load." })); return () => { on = false; }; }, [fn, a]);
  return v;
}

const keyOf = (x: Need) => x.module ?? x.badge!;
function TrainingSheet({ t, onClose }: { t: TaskDetail; onClose: () => void }) {
  const { run } = useTasks();
  const { data, error } = useOnce<{ badges: Need[]; modules: Need[] }>("tsk_training");
  const [on, setOn] = useState<string[]>(() => (t.needs ?? []).map(keyOf));
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState(false);
  const all = [...(data?.badges ?? []), ...(data?.modules ?? [])];
  const save = async () => { setBusy(true); const p = all.filter((x) => on.includes(keyOf(x))).map((x) => (x.module ? { module: x.module } : { badge: x.badge })); if ((await run("tsk_set_needs", { p_task: t.id, p_needs: p }, "Training saved.")) !== undefined) onClose(); else setBusy(false); };
  return (
    <Sheet title="Training this task needs" onClose={onClose}>
      <p className={`mb-3 text-sm ${quiet}`}>People without it get a warning next to their name when you assign them. You can still pick them.</p>
      {error && <p role="alert">{error}</p>}
      {!data ? !error && <Loading /> : !all.length ? <p className="text-sm">There are no badges or published modules in Training yet.</p> : (
        <>
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a badge or module" aria-label="Find a badge or module" className={inputCls} />
          <ul className="my-2 max-h-[45vh] overflow-y-auto">{all.filter((x) => x.name.toLowerCase().includes(find.trim().toLowerCase())).map((x) => (
            <li key={keyOf(x)}><label className="flex min-h-11 items-center gap-2.5 text-sm"><input type="checkbox" checked={on.includes(keyOf(x))} onChange={() => setOn((l) => (l.includes(keyOf(x)) ? l.filter((y) => y !== keyOf(x)) : [...l, keyOf(x)]))} className="size-5 accent-[#15803d]" /><span className="min-w-0 break-words">{x.name}</span><span className={`ml-auto text-xs ${quiet}`}>{x.badge ? "Badge" : "Module"}</span></label></li>
          ))}</ul>
          <button type="button" onClick={save} disabled={busy} className={`${btnCta} ${bigBtn}`}>{busy ? "Saving…" : "Save"}</button>
        </>
      )}
    </Sheet>
  );
}

function PartSheet({ t, onClose }: { t: TaskDetail; onClose: () => void }) {
  const { run } = useTasks();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<PartOption[] | null>(null);
  const [none, setNone] = useState(false);
  const [pick, setPick] = useState<PartOption | null>(null);
  const [n, setN] = useState("1");
  useEffect(() => {
    if (!q.trim()) return;
    let on = true;
    const h = setTimeout(() => rpc<PartOption[] | null>("tsk_find_parts", { p_q: q }).then((r) => { if (on) { setHits(r); setNone(!r); } }).catch(() => on && setHits([])), 250);
    return () => { on = false; clearTimeout(h); };
  }, [q]);
  const save = async () => { if ((await run("tsk_set_part", { p_task: t.id, p_part: pick!.id, p_qty: Number(n) })) !== undefined) { setPick(null); setQ(""); setHits(null); setN("1"); onClose(); } };
  return (
    <Sheet title="Parts it needs" onClose={onClose}>
      {pick ? (
        <form onSubmit={(e) => { e.preventDefault(); save(); }} className="grid gap-4 text-sm">
          <p><b>{pick.ipn ?? pick.code} {pick.name}</b>{pick.free !== null && <span className={`block ${quiet}`}>{num(pick.free)} free in Inventory</span>}</p>
          <label className="flex items-center gap-2"><b>How many?</b><input autoFocus type="number" min={0.01} step="any" required value={n} onChange={(e) => setN(e.target.value)} className={`${inputCls} !w-28`} /> {pick.unit}</label>
          <div className="flex gap-2"><button type="button" onClick={() => setPick(null)} className={btnGhost}>Back</button><button className={`${btnCta} ${bigBtn}`}>Add</button></div>
        </form>
      ) : (
        <>
          <input autoFocus type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or IPN, like FST-M3X10" aria-label="Find a part" className={inputCls} />
          {none && <p className="mt-3 text-sm">You need the Inventory app to add parts. Ask a Lead.</p>}
          {!!q.trim() && hits && <ul className="mt-2 max-h-[45vh] overflow-y-auto">{hits.map((p) => <li key={p.id}><button type="button" onClick={() => setPick(p)} className="flex min-h-11 w-full items-center gap-2 text-left text-sm"><span className="min-w-0 flex-1 break-words"><b className="font-mono text-xs">{p.ipn ?? p.code}</b> {p.name}</span><span className={`text-xs ${quiet}`}>{num(p.free ?? 0)} free</span></button></li>)}
            {!hits.length && !none && <li className="py-3 text-sm">No part by that name.</li>}</ul>}
          <p className={`mt-3 text-xs ${quiet}`}>This only lists what the task needs. It doesn&apos;t take or reserve stock.</p>
        </>
      )}
    </Sheet>
  );
}

function EventSheet({ t, onClose }: { t: TaskDetail; onClose: () => void }) {
  const { run } = useTasks();
  const { data, error } = useOnce<EventOption[]>("tsk_event_options");
  const set = async (id: string | null) => { if ((await run("tsk_event_link", { p_task: t.id, p_event: id }, id ? "It's on the event's to-do list." : "Taken off the event.")) !== undefined) onClose(); };
  return (
    <Sheet title="Put it on an event's to-do list" onClose={onClose}>
      <p className={`mb-2 text-sm ${quiet}`}>It shows on the event&apos;s page, and the event&apos;s organizers can change it too.</p>
      {error && <p role="alert">{error}</p>}
      {!data ? !error && <Loading /> : <ul>{data.map((e) => <li key={e.id}><button type="button" aria-pressed={t.event?.id === e.id} onClick={() => set(e.id)} className="flex min-h-11 w-full items-center gap-2 text-left text-sm font-semibold"><span className="min-w-0 flex-1 break-words">{e.title}{t.event?.id === e.id && " ✓"}</span><span className={`text-xs font-normal ${quiet}`}>{eventDay(e.at)}</span></button></li>)}{!data.length && <li className="py-2 text-sm">No team events coming up.</li>}</ul>}
      {t.event && <button type="button" onClick={() => set(null)} className={`${btnGhost} mt-3`}>Take it off {t.event.title}</button>}
    </Sheet>
  );
}

function TemplateSheet({ t, b, team, onClose }: { t: TaskDetail; b: Board; team: boolean; onClose: () => void }) {
  const { run } = useTasks();
  const [name, setName] = useState(t.title.slice(0, 80));
  const [all, setAll] = useState(!b.manages);
  const save = async () => { if ((await run("tsk_template_from", { p_task: t.id, p_name: name, p_team: all }, "Template saved. Use it from + New task.")) !== undefined) onClose(); };
  return (
    <Sheet title="Save as a template" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="grid gap-4 text-sm">
        <label className="grid gap-1.5"><span className={lbl}>Name</span><input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} className={inputCls} /></label>
        {team && b.manages && <label className="flex items-start gap-2"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} className="mt-1" /><span><b className="block">For every board</b>Otherwise it&apos;s only offered on {b.name}.</span></label>}
        <p className={quiet}>Keeps the description, checklist, subtasks, labels, parts and training. It leaves out the people and the due date.</p>
        <button className={`${btnCta} ${bigBtn}`}>Save template</button>
      </form>
    </Sheet>
  );
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** A card to tape to the part or the bin. Its QR code opens the task, from a phone camera or Inventory's Scan page. */
function printCard(t: TaskDetail, b: Board, who: string) {
  const w = window.open("", "_blank", "width=520,height=420");
  if (!w) return;
  const { path, size } = qrSvgPath(`${SITE_ORIGIN}${taskHref(t.n)}`);
  w.document.write(`<!doctype html><title>${tsk(t.n)}</title><style>@page{margin:.4in}body{margin:0;font-family:system-ui,sans-serif;color:#000}.c{display:flex;gap:.2in;width:5in;border:2px solid #000;border-radius:10px;padding:.18in;box-sizing:border-box}svg{width:1.3in;flex:none}h1{font-size:20px;margin:2px 0 6px;overflow-wrap:anywhere}p{margin:3px 0;font-size:13px}b{font-family:monospace;font-size:16px}li{font-size:12px;list-style:"☐  "}ul{margin:6px 0 0;padding-left:20px}</style>
<div class="c"><svg viewBox="-3 -3 ${size + 6} ${size + 6}" shape-rendering="crispEdges"><path d="${path}"/></svg><div><b>${tsk(t.n)}</b> · ${esc(b.name)}<h1>${esc(t.title)}</h1>${who ? `<p>${esc(who)}</p>` : ""}${t.due ? `<p>Due ${esc(new Date(`${t.due}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }))}</p>` : ""}${t.checklist.length ? `<ul>${t.checklist.slice(0, 8).map((x) => `<li>${esc(x.text)}</li>`).join("")}</ul>` : ""}</div></div>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 200);
}
