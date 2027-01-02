"use client";
// The settings of a widget or a block. Each kind asks for a few things in plain words.
import { useEffect, useState } from "react";
import { errMsg, rpc } from "@/lib/dashboard-client";
import { ACTIONS, CHARTS, LISTS, lookFor, NUMS, RANGES, safeHref, uid, whenText, type ActionKey, type BlockType, type Button, type Cfg, type EventsData, type Item, type TripData } from "@/lib/dashboard";
import { btnSmall, inputCls, muted, toast } from "@/app/portal/inventory/_components/ui";
import { lbl } from "@/components/portal/look";
import { FONTS, GAP_MAX, NAME_AT, PAD_MAX, SIZE_MAX, SIZE_MIN, STYLES, UNITS, type Look, type Unit } from "@/lib/countdown";
import { useDash } from "./ctx";
import { upcoming } from "./parts";
import { LookPick } from "./PollAnswers";

export const field = `${inputCls} min-h-10 text-base md:text-sm`;
export function F({ label, children, note }: { label: string; children: React.ReactNode; note?: string }) {
  return <label className="grid gap-1.5"><span className={lbl}>{label}</span>{children}{note && <span className={`text-xs ${muted}`}>{note}</span>}</label>;
}
export function Tick({ on, set, children, note }: { on: boolean; set: (v: boolean) => void; children: React.ReactNode; note?: string }) {
  return <label className="flex cursor-pointer items-start gap-2.5 text-sm"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} className="mt-0.5 size-4.5 shrink-0 accent-[#6b1e2a]" /><span>{children}{note && <span className={`block text-xs ${muted}`}>{note}</span>}</span></label>;
}

/** Date and time in this device's own time zone, as the field wants it. */
const local = (iso?: string) => { if (!iso) return ""; const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : undefined);

/** Sources this person can use. On the team page only the ones that are the same for everyone. */
function useChoices<T extends { need?: string; team?: boolean; label: string }>(all: Record<string, T>, now?: string) {
  const { ok, team } = useDash();
  return Object.entries(all).filter(([k, v]) => k === now || ((!v.need || ok.has(v.need)) && (!team || v.team)));
}
export function NumPick({ value, set, label = "What to count" }: { value?: string; set: (v: string) => void; label?: string }) {
  const list = useChoices(NUMS, value);
  return <F label={label}><select value={value ?? ""} onChange={(e) => set(e.target.value)} className={field}>{!value && <option value="">Pick one</option>}{list.map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></F>;
}

function EventPick({ cfg, set, note = "If the event moves, the countdown moves with it." }: { cfg: Cfg; set: (c: Partial<Cfg>) => void; note?: string }) {
  const [list, setList] = useState<ReturnType<typeof upcoming> | null>(null);
  useEffect(() => {
    let live = true;
    rpc<Record<string, EventsData>>("dash_data", { p_keys: ["events|240"] }).then((d) => { if (live) setList(d["events|240"] ? upcoming(d["events|240"], Date.now(), 240).slice(0, 200) : []); }).catch(() => { if (live) setList([]); });
    return () => { live = false; };
  }, []);
  const val = cfg.event ? `${cfg.event}|${cfg.occ ?? ""}` : "";
  return (
    <F label="Calendar event" note={note}>
      <select value={val} onChange={(e) => { const [event, occ] = e.target.value.split("|"); set({ event, occ: occ || undefined, at: undefined }); }} className={field}>
        <option value="" disabled>{list ? (list.length ? "Pick an event" : "Nothing on the calendar") : "Loading…"}</option>
        {val && !list?.some((x) => `${x.id}|${x.occ}` === val) && <option value={val}>The event you picked</option>}
        {list?.map((x) => <option key={`${x.id}|${x.occ}`} value={`${x.id}|${x.occ}`}>{x.title}, {whenText(x.start, x.allDay)}</option>)}
      </select>
    </F>
  );
}

/** Where a countdown or timer rings besides this screen. */
function Phones({ cfg, set, email }: { cfg: Cfg; set: (c: Partial<Cfg>) => void; email?: boolean }) {
  const { team } = useDash();
  const all = team ? "everyone's phones" : "my phone";
  return (
    <div className="grid gap-2">
      <Tick on={email || team ? !!cfg.phone : cfg.phone !== false} set={(phone) => set({ phone })} note={team ? "Goes to members who left Team Dashboard alerts on in Settings." : "Uses your phone alerts from Settings, My Notifications."}>Buzz {all} when it ends</Tick>
      {email && <Tick on={!!cfg.email} set={(v) => set({ email: v })} note="Can arrive up to half an hour later.">Send an email too</Tick>}
    </div>
  );
}

function Buttons({ cfg, set, timer }: { cfg: Cfg; set: (c: Partial<Cfg>) => void; timer: boolean }) {
  const list = cfg.buttons ?? [], put = (i: number, b: Partial<Button>) => set({ buttons: list.map((x, n) => (n === i ? { ...x, ...b } : x)) });
  const { team } = useDash();
  return (
    <fieldset className="grid gap-3"><legend className={`mb-1.5 ${lbl}`}>Buttons</legend>
      {list.map((b, i) => (
        <div key={i} className="grid gap-2 rounded-lg border border-[color:var(--p-border)] p-2.5">
          <div className="flex gap-2"><input value={b.t} onChange={(e) => put(i, { t: e.target.value })} maxLength={40} aria-label={`Button ${i + 1} text`} placeholder="What it says" className={field} />
            <button type="button" className={btnSmall} aria-label={`Remove ${b.t || "button"}`} onClick={() => set({ buttons: list.filter((_, n) => n !== i) })}>×</button></div>
          <select value={b.do} onChange={(e) => put(i, { do: e.target.value as ActionKey })} aria-label={`What button ${i + 1} does`} className={field}>
            {Object.entries(ACTIONS).filter(([k]) => k !== "timer" || timer || b.do === "timer").map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          {b.do === "link" && <><input value={b.href ?? ""} onChange={(e) => put(i, { href: e.target.value })} aria-label="Page or link" placeholder="/portal/calendar or https://…" className={field} inputMode="url" />
            {!!b.href && !safeHref(b.href) && <span className="text-xs text-[color:var(--p-error-text)]">Use a page that starts with / or a link that starts with https://</span>}</>}
        </div>
      ))}
      {list.length < 8 && <button type="button" className={`${btnSmall} w-fit`} onClick={() => set({ buttons: [...list, { t: "", do: "link", href: "" }] })}>+ Add a button</button>}
      {team && <p className={`text-xs ${muted}`}>Whoever presses a button does it as themselves, with what they&apos;re allowed to do.</p>}
    </fieldset>
  );
}
function Items({ cfg, set }: { cfg: Cfg; set: (c: Partial<Cfg>) => void }) {
  const list = cfg.list ?? [];
  const move = (i: number, d: number) => { const l = [...list]; [l[i], l[i + d]] = [l[i + d]!, l[i]!]; set({ list: l }); };
  return (
    <fieldset className="grid gap-2"><legend className={`mb-1.5 ${lbl}`}>Things to tick</legend>
      {list.map((x, i) => (
        <div key={x.id} className="flex items-center gap-1.5">
          <input value={x.t} onChange={(e) => set({ list: list.map((y) => (y.id === x.id ? { ...y, t: e.target.value } : y)) })} maxLength={200} aria-label={`Item ${i + 1}`} className={field} />
          <button type="button" className={btnSmall} disabled={!i} aria-label="Move up" onClick={() => move(i, -1)}>↑</button>
          <button type="button" className={btnSmall} disabled={i === list.length - 1} aria-label="Move down" onClick={() => move(i, 1)}>↓</button>
          <button type="button" className={btnSmall} aria-label={`Remove ${x.t || "item"}`} onClick={() => set({ list: list.filter((y) => y.id !== x.id) })}>×</button>
        </div>
      ))}
      {list.length < 60 && <button type="button" className={`${btnSmall} w-fit`} onClick={() => set({ list: [...list, { id: uid(), t: "" }] })}>+ Add an item</button>}
    </fieldset>
  );
}

function ChartForm({ cfg, set }: { cfg: Cfg; set: (c: Partial<Cfg>) => void }) {
  const list = useChoices(CHARTS, cfg.metric), { data } = useDash();
  const m = CHARTS[cfg.metric ?? ""];
  const [boards, setBoards] = useState<{ id: string; t: string }[] | null>((data.boards as { id: string; t: string }[]) ?? null);
  useEffect(() => {
    if (!m?.board || boards) return;
    let live = true;
    rpc<Record<string, { id: string; t: string }[] | null>>("dash_data", { p_keys: ["boards"] }).then((d) => { if (live) setBoards(d.boards ?? []); }).catch(() => {});
    return () => { live = false; };
  }, [m?.board, boards]);
  return (
    <>
      <F label="What to show"><select value={cfg.metric ?? ""} onChange={(e) => set({ metric: e.target.value, form: undefined, board: undefined })} className={field}>
        {!cfg.metric && <option value="">Pick one</option>}{list.map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></F>
      {m && !m.now && <F label="How far back"><select value={cfg.range ?? "8"} onChange={(e) => set({ range: e.target.value })} className={field}>{RANGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>}
      {m?.board && <F label="Which board"><select value={cfg.board ?? ""} onChange={(e) => set({ board: e.target.value || undefined })} className={field}><option value="">All of them</option>{boards?.map((b) => <option key={b.id} value={b.id}>{b.t}</option>)}{cfg.board && !boards?.some((b) => b.id === cfg.board) && <option value={cfg.board}>The board you picked</option>}</select></F>}
      {m?.by === "time" && !m.money && <F label="Drawn as"><select value={cfg.form ?? m.form} onChange={(e) => set({ form: e.target.value as "bars" | "line" })} className={field}><option value="bars">Columns</option><option value="line">A line</option></select></F>}
    </>
  );
}

/** The season countdown's own dates, next to the ones that come from the calendar. */
function Dates({ cfg, set }: { cfg: Cfg; set: (c: Partial<Cfg>) => void }) {
  const list = cfg.dates ?? [], put = (id: string, c: Partial<(typeof list)[number]>) => set({ dates: list.map((x) => (x.id === id ? { ...x, ...c } : x)) });
  return (
    <fieldset className="grid gap-2"><legend className={`mb-1.5 ${lbl}`}>Your own dates</legend>
      <p className={`text-xs ${muted}`}>Calendar events with &quot;Add a countdown&quot; ticked show by themselves. Add anything here that isn&apos;t on the calendar.</p>
      {list.map((x, i) => (
        <div key={x.id} className="grid gap-1.5 rounded-lg border border-[color:var(--p-border)] p-2.5">
          <div className="flex gap-2"><input value={x.t} onChange={(e) => put(x.id, { t: e.target.value })} maxLength={60} aria-label={`Date ${i + 1} name`} placeholder="Robot done" className={field} /><button type="button" className={btnSmall} aria-label={`Remove ${x.t || "date"}`} onClick={() => set({ dates: list.filter((y) => y.id !== x.id) })}>×</button></div>
          <input type="datetime-local" value={local(x.at)} onChange={(e) => put(x.id, { at: fromLocal(e.target.value) ?? "" })} aria-label={`Date ${i + 1}`} className={field} />
        </div>
      ))}
      {list.length < 12 && <button type="button" className={`${btnSmall} w-fit`} onClick={() => set({ dates: [...list, { id: uid(), t: "", at: "" }] })}>+ Add a date</button>}
    </fieldset>
  );
}
function TripForm({ cfg, set }: { cfg: Cfg; set: (c: Partial<Cfg>) => void }) {
  const { data, again, canPoll } = useDash(), saved = Object.entries(data).find(([k]) => k.startsWith("trip|"))?.[1] as TripData | null | undefined;
  const [byEvent, setByEvent] = useState(!!cfg.event), [shop, setShop] = useState<string | null>(null);
  // Saved as soon as they leave the box: it belongs to the whole team, not to this widget.
  const save = async () => {
    if (shop === null || shop.trim() === (saved?.from ?? "")) return;
    try { await rpc("dash_shop", { p_address: shop ?? "" }); await again(Object.keys(data).filter((k) => k.startsWith("trip|"))); setShop(null); toast({ text: "The shop's address is saved for everyone." }); } catch (e) { toast({ text: errMsg(e), bad: true }); }
  };
  return (
    <>
      <F label="Which event"><select value={byEvent ? "event" : "next"} onChange={(e) => { const ev = e.target.value === "event"; setByEvent(ev); if (!ev) set({ event: undefined, occ: undefined }); }} className={field}><option value="next">The next one away from the shop</option><option value="event">One I pick</option></select></F>
      {byEvent && <EventPick cfg={cfg} set={set} note="It needs a street address, or a city and state, as its location." />}
      <F label="Minutes to be there early"><input type="number" min={0} max={240} value={cfg.early ?? 15} onChange={(e) => set({ early: Math.min(240, Math.max(0, Math.round(Number(e.target.value) || 0))) })} className={field} /></F>
      {canPoll && <div className="grid gap-1.5"><F label="The shop's address, for everyone" note="Used only to work out the drive. It's sent to the map service along with the event's address."><input value={shop ?? saved?.from ?? ""} onChange={(e) => setShop(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }} maxLength={300} placeholder="123 Main St, Houston, TX" className={field} /></F></div>}
    </>
  );
}

const PLACES = ["Top left", "Top", "Top right", "Left", "Middle", "Right", "Bottom left", "Bottom", "Bottom right"];
const chip = (on: boolean) => `min-h-10 rounded-lg border px-3 text-sm font-semibold ${on ? "border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "border-[color:var(--p-border-strong)] text-[color:var(--p-text)] hover:bg-[color:var(--p-hint-bg)]"}`;
/** How the time looks. `block`: inside a custom widget, where the blocks around it decide the height. */
function LookForm({ type, cfg, set, block }: { type: "cd" | "count" | "timer" | "season"; cfg: Cfg; set: (c: Partial<Cfg>) => void; block: boolean }) {
  const look = lookFor(type, cfg, block), put = (l: Partial<Look>) => set({ look: { ...cfg.look, ...l } }), side = look.name === "left" || look.name === "right", timer = type === "timer";
  const toggle = (u: Unit) => { const now = look.units ?? [], next = now.includes(u) ? now.filter((x) => x !== u) : [...now, u]; put({ units: next.length ? next : undefined }); };
  const slider = (label: string, k: "ts" | "ns") => <label className="grid gap-1.5"><span className={`flex justify-between ${lbl}`}><span>{label}</span><span>{look[k]}</span></span><input type="range" min={SIZE_MIN} max={SIZE_MAX} step={0.5} value={look[k]} onChange={(e) => put({ ts: look.ts, ns: look.ns, [k]: Number(e.target.value) })} className="h-8 w-full accent-[#6b1e2a]" /></label>;
  return (
    <fieldset className="grid gap-4 border-t border-[color:var(--p-border)] pt-4"><legend className="sr-only">Look</legend>
      <div className="flex items-center justify-between gap-2"><b className="text-base">How it looks</b>{cfg.look && <button type="button" className={btnSmall} onClick={() => set({ look: undefined })}>Start over</button>}</div>
      {!timer && <fieldset className="grid gap-1.5"><legend className={`mb-1.5 ${lbl}`}>Count in</legend>
        <div className="flex flex-wrap gap-1.5"><button type="button" aria-pressed={!look.units} className={chip(!look.units)} onClick={() => put({ units: undefined })}>Automatic</button>
          {(Object.keys(UNITS) as Unit[]).map((u) => <button key={u} type="button" aria-pressed={!!look.units?.includes(u)} className={chip(!!look.units?.includes(u))} onClick={() => toggle(u)}>{UNITS[u]}</button>)}</div>
        <span className={`text-xs ${muted}`}>{look.units ? "Pick one, or as many as you like together." : "Days, hours, minutes and seconds, or fewer where there's little room."}</span></fieldset>}
      <F label="Numbers"><select value={look.style} onChange={(e) => put({ style: e.target.value as Look["style"] })} className={field}>{Object.entries(STYLES).map(([k, l]) => <option key={k} value={k}>{timer ? l.replace("13d 15h 36m", "9m 30s").replace("13d 15:36:45", "9:30") : l}</option>)}</select></F>
      <F label="Its name goes"><select value={look.name} onChange={(e) => put({ name: e.target.value as Look["name"] })} className={field}>{Object.entries(NAME_AT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
      {look.name !== "none" && type !== "season" && <F label="What the name says"><input value={cfg.look?.text ?? ""} onChange={(e) => put({ text: e.target.value || undefined })} maxLength={60} placeholder={cfg.label || cfg.title || (cfg.event ? "The event's name" : "2027 Kickoff")} className={field} /></F>}
      {look.name !== "none" && type === "season" && <p className={`-mt-2 text-xs ${muted}`}>The name comes from the date or the calendar event. To call an event something else here, add your own date on the same day, sharing a word with it.</p>}
      {side && <Tick on={look.apart} set={(apart) => put({ apart })} note={`${look.apart ? "" : "Off: they stay together as one group, placed by the spot you pick below. "}On a phone, or anywhere narrow, the name goes above.`}>Push them apart: name at one edge, time at the other</Tick>}
      {side && !look.apart && <label className="grid gap-1.5"><span className={`flex justify-between ${lbl}`}><span>Space between name and time</span><span>{look.gap}</span></span><input type="range" min={0} max={GAP_MAX} step={0.5} value={look.gap} onChange={(e) => put({ gap: Number(e.target.value) })} className="h-8 w-full accent-[#6b1e2a]" /></label>}
      <Tick on={look.fill} set={(fill) => put({ fill })} note={look.fill ? (look.name === "none" ? undefined : "The two sizes below set how big each is next to the other.") : "Anything too big for the widget is made smaller, never cut off."}>{block ? "Fill the widget's width" : "Make it as big as the widget allows"}</Tick>
      {!(look.fill && look.name === "none") && <div className={look.name === "none" ? "" : "grid grid-cols-2 gap-4"}>{slider("Time size", "ts")}{look.name !== "none" && slider("Name size", "ns")}</div>}
      <F label="Font"><select value={look.font} onChange={(e) => put({ font: e.target.value })} className={field}>{Object.entries(FONTS).map(([k, f]) => <option key={k} value={k}>{f.name}</option>)}</select></F>
      <div className="flex flex-wrap gap-1.5"><button type="button" aria-pressed={!look.light} className={chip(!look.light)} onClick={() => put({ light: !look.light })}>Bold</button><button type="button" aria-pressed={look.italic} className={`${chip(look.italic)} italic`} onClick={() => put({ italic: !look.italic })}>Italic</button>
        <button type="button" aria-pressed={look.color === "accent"} className={chip(look.color === "accent")} onClick={() => put({ color: look.color === "accent" ? "text" : "accent" })}>Theme&apos;s accent color</button></div>
      <fieldset><legend className={`mb-1.5 ${lbl}`}>Where in the widget</legend>
        <div className="grid w-fit grid-cols-3 gap-1">{PLACES.map((l, i) => <button key={l} type="button" aria-label={l} title={l} aria-pressed={look.pos === i} onClick={() => put({ pos: i })} className={`grid h-9 w-12 place-items-center rounded border ${look.pos === i ? "border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)]" : "border-[color:var(--p-border-strong)] hover:bg-[color:var(--p-hint-bg)]"}`}><span aria-hidden className={`size-2 rounded-full ${look.pos === i ? "bg-[color:var(--p-cta-text)]" : "bg-[color:var(--p-text-muted)]"}`} /></button>)}</div></fieldset>
      <div className={block ? "" : "grid grid-cols-2 gap-4"}>{([["px", "Space at the sides"], ["py", "Space above and below"]] as const).filter(([k]) => !block || k === "px").map(([k, l]) => (
        <label key={k} className="grid gap-1.5"><span className={`flex justify-between gap-2 ${lbl}`}><span>{l}</span><span>{look[k]}%</span></span><input type="range" min={0} max={PAD_MAX} value={look[k]} onChange={(e) => put({ [k]: Number(e.target.value) })} className="h-8 w-full self-end accent-[#6b1e2a]" /></label>))}</div>
      <div className="grid gap-2">
        {!timer && <Tick on={look.date} set={(date) => put({ date })}>Show the date under it</Tick>}
        {type === "season" && <Tick on={look.rest} set={(rest) => put({ rest })}>List what comes after it</Tick>}
        {!block && <Tick on={look.bare} set={(bare) => put({ bare })} note="Leaves the whole widget for the countdown. The bar still shows while you edit the page.">Hide the title bar</Tick>}
      </div>
    </fieldset>
  );
}

/** Everything one kind of widget or block can be set to. `timer`: a button may start a timer next to it. */
export function KindForm({ type, cfg, set, timer = false, block = false }: { type: BlockType | Item["type"]; cfg: Cfg; set: (c: Partial<Cfg>) => void; timer?: boolean; block?: boolean }) {
  const lists = useChoices(LISTS, cfg.src);
  const [byEvent, setByEvent] = useState(!!cfg.event);
  const { team } = useDash();
  switch (type) {
    case "num": return <NumPick value={cfg.src} set={(src) => set({ src })} />;
    case "bar": return <><NumPick value={cfg.src} set={(src) => set({ src })} /><Goal cfg={cfg} set={set} /></>;
    case "hours": return <Goal cfg={cfg} set={set} label="Hours goal for the season (optional)" />;
    case "chart": return <ChartForm cfg={cfg} set={set} />;
    case "list": return <><F label="List"><select value={cfg.src ?? ""} onChange={(e) => set({ src: e.target.value })} className={field}>{lists.map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></F>
      <F label="How many to show"><input type="number" min={1} max={20} value={cfg.count ?? 3} onChange={(e) => set({ count: Math.min(20, Math.max(1, Number(e.target.value) || 1)) })} className={field} /></F></>;
    case "check": case "todo": return <Items cfg={cfg} set={set} />;
    case "cd": case "count": return (
      <>
        <F label="Count down to"><select value={byEvent ? "event" : "date"} onChange={(e) => { const ev = e.target.value === "event"; setByEvent(ev); set(ev ? { at: undefined } : { event: undefined, occ: undefined }); }} className={field}><option value="date">A date and time</option><option value="event">A calendar event</option></select></F>
        {byEvent ? <EventPick cfg={cfg} set={set} /> : <F label="Date and time"><input type="datetime-local" value={local(cfg.at)} onChange={(e) => set({ at: fromLocal(e.target.value) })} className={field} /></F>}
        <Phones cfg={cfg} set={set} email />
        <LookForm type={type} cfg={cfg} set={set} block={block} />
      </>
    );
    case "timer": return (
      <>
        <F label="Kind"><select value={cfg.mode ?? "down"} onChange={(e) => set({ mode: e.target.value as "down" | "up" })} className={field}><option value="down">Count down</option><option value="up">Stopwatch</option></select></F>
        {cfg.mode !== "up" && <><F label="Minutes"><input type="number" min={1} max={4300} step="any" value={+((cfg.secs ?? 600) / 60).toFixed(2)} onChange={(e) => set({ secs: Math.min(258000, Math.max(5, Math.round((Number(e.target.value) || 1) * 60))) })} className={field} /></F>
          <Phones cfg={cfg} set={set} /></>}
        {team && <p className={`text-xs ${muted}`}>Everyone sees the same timer. People who can edit this page start and stop it.</p>}
        <LookForm type="timer" cfg={cfg} set={set} block={block} />
      </>
    );
    case "btns": return <Buttons cfg={cfg} set={set} timer={timer} />;
    case "text": case "news": return (
      <>
        <F label={type === "news" ? "Announcement" : "Text"}><textarea value={cfg.text ?? ""} onChange={(e) => set({ text: e.target.value })} rows={4} maxLength={1000} className={field} /></F>
        {type === "news" && <><F label="Take it down after (optional)"><input type="datetime-local" value={local(cfg.until)} onChange={(e) => set({ until: fromLocal(e.target.value) })} className={field} /></F>
          <Tick on={!!cfg.urgent} set={(urgent) => set({ urgent })} note="Sent once when you publish, to members who left Team Dashboard alerts on.">Important: also send it to phones and email</Tick></>}
      </>
    );
    case "match": return <Tick on={!!cfg.phone} set={(phone) => set({ phone })} note={`Comes from Nexus, so the event needs its Nexus code in Competition.${team ? " Goes to members who left Team Dashboard alerts on in Settings." : " Uses your phone alerts from Settings, My Notifications."}`}>Buzz {team ? "everyone's phones" : "my phone"} when we&apos;re called to the queue</Tick>;
    case "season": return <><Dates cfg={cfg} set={set} /><LookForm type="season" cfg={cfg} set={set} block={block} /></>;
    case "poll": return <LookPick label="How polls look here" first="However each poll was set up" value={cfg.polls} set={(polls) => set({ polls })} note="Only in this widget. Each poll has its own setting too, in New poll and Edit." />;
    case "trip": return <TripForm cfg={cfg} set={set} />;
    case "note": return team ? <F label="Note"><textarea value={cfg.text ?? ""} onChange={(e) => set({ text: e.target.value })} rows={6} maxLength={4000} className={field} /></F> : null;
    default: return null;
  }
}
function Goal({ cfg, set, label = "Goal" }: { cfg: Cfg; set: (c: Partial<Cfg>) => void; label?: string }) {
  return <F label={label}><input type="number" min={0} max={100000} value={cfg.goal ?? ""} onChange={(e) => set({ goal: e.target.value === "" ? undefined : Math.max(0, Number(e.target.value)) })} className={field} /></F>;
}
