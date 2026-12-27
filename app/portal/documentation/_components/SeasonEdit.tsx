"use client";
// Writing one public season page: a draft that is saved here, previewed, and put on the public site with Publish.
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { youtube, type DocRow } from "@/lib/docs";
import { SECTIONS_ON_PAGE, isDay, shortDay, web, type Listed, type PageSection, type SeasonDraft, type Stop } from "@/lib/site-seasons";
import { rpc } from "@/lib/inventory-client";
import { publishSeason } from "../website/actions";
import { DocLine, Empty, Lab, Sure } from "./bits";
import { PhotoPick } from "./PhotoPick";
import { Page, useLoad, useSave } from "./shell";
import { btnCta, btnGhost, btnSmall, card, errorBox, inputCls, muted, okText, waitText } from "./ui";
import { StateTag } from "./Website";

interface Full { year: number; draft: SeasonDraft; live: boolean; changed: boolean; live_at: string | null; live_by: string | null; at: string; by: string | null; log: (DocRow & { on: string; site: boolean; newer: boolean; pics: boolean })[]; counts: { photos: number; outreach: number; offseason: number; docs: number } }
interface Ev { id: string; title: string; type: string; date: string; end: string }

export function SeasonEdit({ year }: { year: number }) {
  const { data, err, reload } = useLoad(`season:${year}`, () => rpc<Full | null>("site_get", { p_year: year }));
  return (
    <Page need="website" over={<Link href="/portal/documentation/website">Website</Link>} title={`${year} season page`} sub="Fill in what you have. Parts left empty don't show, and nothing is public until you press Publish.">
      {err && <p className={errorBox}>{err}</p>}
      {data ? <Form key={year} s={data} reload={reload} /> : !err && <p className={muted}>{data === null ? "Loading…" : ""}</p>}
    </Page>
  );
}

const long = (a: string, b: string) => {
  const m = (s: string) => new Date(`${s}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
  return a === b ? m(a) : a.slice(0, 7) === b.slice(0, 7) ? `${m(a)} to ${Number(b.slice(8))}` : `${m(a)} to ${m(b)}`;
};

/** Rows someone can add, change, move and remove. */
function List<T extends object>({ value, onChange, fresh, add, draw, extra }: { value: T[]; onChange: (v: T[]) => void; fresh: T; add: string; draw: (row: T, set: (p: Partial<T>) => void, i: number) => ReactNode; extra?: ReactNode }) {
  const move = (i: number, by: number) => { const v = [...value], [x] = v.splice(i, 1); v.splice(i + by, 0, x!); onChange(v); };
  return (
    <div className="space-y-2.5">
      {value.map((r, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2 rounded-[10px] border border-[color:var(--t-line)] p-2 sm:flex-nowrap">
          <div className="flex min-w-0 flex-1 basis-full flex-wrap gap-2 sm:basis-0">{draw(r, (p) => onChange(value.map((x, n) => (n === i ? { ...x, ...p } : x))), i)}</div>
          <span className="flex shrink-0 gap-1"><button type="button" aria-label={`Move row ${i + 1} up`} disabled={!i} className={btnSmall} onClick={() => move(i, -1)}>↑</button><button type="button" aria-label={`Move row ${i + 1} down`} disabled={i === value.length - 1} className={btnSmall} onClick={() => move(i, 1)}>↓</button><button type="button" aria-label={`Remove row ${i + 1}`} className={btnSmall} onClick={() => onChange(value.filter((_, n) => n !== i))}>×</button></span>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">{value.length < 40 && <button type="button" className={btnGhost} onClick={() => onChange([...value, { ...fresh }])}>{add}</button>}{extra}</div>
    </div>
  );
}
const In = ({ v, set, name, w = "flex-1 basis-32", max = 120, type = "text" }: { v: string | undefined; set: (v: string) => void; name: string; w?: string; max?: number; type?: string }) => <input type={type} value={v ?? ""} onChange={(e) => set(e.target.value)} placeholder={name} aria-label={name} title={name} maxLength={type === "text" ? max : undefined} className={`${inputCls} !w-auto min-w-0 ${w}`} />;

function Part({ name, about, on, onToggle, children }: { name: string; about: ReactNode; /** Undefined: always shows. */ on?: boolean; onToggle?: (on: boolean) => void; children?: ReactNode }) {
  return (
    <section className={`${card} p-4`}>
      <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h2 className="!m-0 font-display !text-lg font-bold text-[color:var(--t-title)]">{name}</h2><p className={`!mb-0 mt-0.5 text-[13.5px] ${muted}`}>{about}</p></div>
        {onToggle && <label className="flex min-h-9 shrink-0 cursor-pointer items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={on} onChange={(e) => onToggle(e.target.checked)} />Show this section</label>}</div>
      {children && <div className={`mt-3 space-y-4 ${on === false ? "opacity-60" : ""}`}>{children}</div>}
    </section>
  );
}

function Form({ s, reload }: { s: Full; reload: () => Promise<void> }) {
  const [d, setD] = useState<SeasonDraft>(s.draft), [saved, setSaved] = useState(JSON.stringify(s.draft)), [awards, setAwards] = useState((s.draft.awards ?? []).join("\n"));
  const base = useRef(s.at);
  const [pick, setPick] = useState(false), [ask, setAsk] = useState<"on" | "off" | null>(null), [note, setNote] = useState<string | null>(null);
  const { save, busy, mark } = useSave();
  const { data: events } = useLoad(`site-events:${s.year}`, () => rpc<Ev[]>("site_events", { p_year: s.year }));
  const set = <K extends keyof SeasonDraft>(k: K, v: SeasonDraft[K]) => setD((o) => ({ ...o, [k]: v }));
  const dirty = JSON.stringify(d) !== saved;
  useEffect(() => { if (!dirty) return; const f = (e: BeforeUnloadEvent) => e.preventDefault(); window.addEventListener("beforeunload", f); return () => window.removeEventListener("beforeunload", f); }, [dirty]);
  const put = async () => {
    const bad = (d.links ?? []).find((l) => (l.label.trim() || l.url.trim()) && !web(l.url.trim()));
    if (bad) throw new Error(`Paste the whole address for “${bad.label || bad.url}”, starting with https://`);
    if (d.game_video?.trim() && !youtube(d.game_video)) throw new Error("The game video has to be a YouTube link.");
    base.current = await rpc<string>("site_save", { p_year: s.year, p_draft: d, p_base: base.current });
    setSaved(JSON.stringify(d));
  };
  const publish = (on: boolean) => save(async () => { if (on) await put(); const r = await publishSeason(s.year, on, true); if (r.error) throw new Error(r.error); setNote(r.note ?? null); setAsk(null); await reload(); }, on ? "✓ Published" : "✓ Taken off the website");
  const part = (k: PageSection) => ({ name: SECTIONS_ON_PAGE[k], on: !d.off?.includes(k), onToggle: (on: boolean) => set("off", on ? (d.off ?? []).filter((x) => x !== k) : [...(d.off ?? []), k]) });
  const hero = d.hero, heroSrc = hero && ("src" in hero ? hero.src : `/api/documentation/media/${hero.media}?s=400`);
  const fromEvents = (label: string, add: (e: Ev) => void) => !!events?.length && <select aria-label={label} value="" onChange={(e) => { const x = events.find((v) => v.id === e.target.value); if (x) add(x); }} className={`${inputCls} !w-auto min-w-0 max-w-full !py-1.5 text-sm`}><option value="">{label}</option>{events.map((e) => <option key={e.id} value={e.id}>{e.title} ({shortDay(e.date)}, {e.date.slice(0, 4)})</option>)}</select>;
  const listed = (k: "outreach" | "offseason", hint: string) => <>
    <Lab text="A few sentences" htmlFor={`s-${k}`}><textarea id={`s-${k}`} rows={3} maxLength={3000} value={d[`${k}_text`] ?? ""} onChange={(e) => set(`${k}_text`, e.target.value)} className={inputCls} /></Lab>
    <List<Listed> value={d[k] ?? []} onChange={(v) => set(k, v)} fresh={{ name: "", when: "", note: "" }} add="+ Add an event" extra={fromEvents("Add from Team Events", (e) => set(k, [...(d[k] ?? []), { name: e.title, when: long(e.date, e.end), note: "" }]))}
      draw={(r, up) => <><In v={r.name} set={(v) => up({ name: v })} name="Event" /><In v={r.when} set={(v) => up({ when: v })} name="When" w="w-36" /><In v={r.note} set={(v) => up({ note: v })} name={hint} w="flex-[2] basis-48" max={300} /></>} />
  </>;
  const media = (n: number, one: string, many: string) => `${n} approved ${n === 1 ? one : many}`;
  return (
    <div className="max-w-4xl space-y-5 pb-16">
      <div className={`${card} z-20 p-3 shadow-md md:sticky md:top-[74px]`}>
        <div className="flex flex-wrap items-center gap-2">
          <StateTag live={s.live} changed={s.changed || dirty} />
          <span className="ml-auto flex flex-wrap items-center gap-2">{mark}{dirty && <span className={`text-sm ${waitText}`}>Not saved</span>}
            <button type="button" disabled={busy || !dirty} className={btnGhost} onClick={() => save(async () => { await put(); await reload(); })}>Save draft</button>
            <button type="button" disabled={busy} className={btnGhost} onClick={() => { const w = window.open("", "_blank"); save(async () => { try { if (dirty) { await put(); await reload(); } } catch (e) { w?.close(); throw e; } if (w) w.location.href = `/seasons/preview?year=${s.year}`; }, ""); }}>Preview</button>
            {s.live && <button type="button" disabled={busy} className={btnGhost} onClick={() => setAsk("off")}>Unpublish</button>}
            <button type="button" disabled={busy || (s.live && !s.changed && !dirty)} className={btnCta} onClick={() => setAsk("on")}>{s.live ? "Publish changes" : "Publish"}</button></span>
        </div>
        {ask === "on" && <div className="mt-3"><Sure yes={s.live ? "Publish changes" : `Publish ${s.year}`} busy={busy} onNo={() => setAsk(null)} onYes={() => publish(true)}>Anyone will be able to see the {s.year} page, with everything approved for it: {s.log.filter((l) => l.site).length} log entries, {media(s.counts.photos, "photo or video", "photos and videos")}, and {s.counts.outreach + s.counts.offseason + s.counts.docs} docs.{hero && "media" in hero && " Check that everyone in the main photo has a media release."}</Sure></div>}
        {ask === "off" && <div className="mt-3"><Sure yes="Take it off the website" busy={busy} onNo={() => setAsk(null)} onYes={() => publish(false)}>Visitors won&apos;t be able to open the {s.year} page, its log or its photos. The draft stays here.</Sure></div>}
        {s.live && !ask && <p className={`!mb-0 mt-2 text-[13px] ${muted}`}>Public at <a href={`/seasons/${s.year}`} target="_blank" rel="noopener">/seasons/{s.year}</a>{s.live_by && `, published by ${s.live_by}`}</p>}
        {note && <p role="status" className={`!mb-0 mt-2 text-[13px] ${waitText}`}>{note}</p>}
      </div>

      <Part name="The top of the page" about="The robot, the game and how the season went.">
        <div className="grid gap-4 sm:grid-cols-2"><Lab text="Robot" htmlFor="s-r"><input id="s-r" value={d.robot ?? ""} maxLength={60} onChange={(e) => set("robot", e.target.value)} className={inputCls} /></Lab><Lab text="Game" htmlFor="s-g"><input id="s-g" value={d.game ?? ""} maxLength={60} onChange={(e) => set("game", e.target.value)} className={inputCls} /></Lab></div>
        <Lab text="About the robot" htmlFor="s-b" hint="One to three sentences."><textarea id="s-b" rows={3} maxLength={1200} value={d.blurb ?? ""} onChange={(e) => set("blurb", e.target.value)} className={inputCls} /></Lab>
        <Lab text="Main photo">
          <div className="flex flex-wrap items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- served by our own route, sized already */}
            {heroSrc && <img src={heroSrc} alt="" className="h-24 w-32 rounded-lg object-cover" />}
            <button type="button" className={btnGhost} onClick={() => setPick(true)}>{hero ? "Change photo" : "Pick from Media"}</button>{hero && <button type="button" className={btnGhost} onClick={() => set("hero", null)}>Remove</button>}
          </div></Lab>
        <Lab text="Numbers" hint="Such as 14-22, qualification record."><List value={d.stats ?? []} onChange={(v) => set("stats", v)} fresh={{ n: "", label: "" }} add="+ Add a number" draw={(r, up) => <><In v={r.n} set={(v) => up({ n: v })} name="Number" w="w-32" max={20} /><In v={r.label} set={(v) => up({ label: v })} name="What it is" max={40} /></>} /></Lab>
        <Lab text="Treasure haul" htmlFor="s-a" hint="One award on each line."><textarea id="s-a" rows={4} value={awards} onChange={(e) => { setAwards(e.target.value); set("awards", e.target.value.split("\n").map((x) => x.trim().slice(0, 120)).filter(Boolean).slice(0, 30)); }} className={inputCls} /></Lab>
        <Lab text="Buttons" hint="Links to CAD, code, match results and the like. Make sure the CAD and code are open to the public."><List value={d.links ?? []} onChange={(v) => set("links", v)} fresh={{ label: "", url: "" }} add="+ Add a button" draw={(r, up) => <><In v={r.label} set={(v) => up({ label: v })} name="Name" w="w-36" max={40} /><In v={r.url} set={(v) => up({ url: v })} name="https://" max={1000} /></>} /></Lab>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"><Lab text="Line on the Seasons page" htmlFor="s-c"><input id="s-c" value={d.card ?? ""} maxLength={140} onChange={(e) => set("card", e.target.value)} className={inputCls} /></Lab><Lab text="Tag beside the year" htmlFor="s-t"><input id="s-t" value={d.tag ?? ""} maxLength={24} placeholder="5 awards" onChange={(e) => set("tag", e.target.value)} className={inputCls} /></Lab></div>
      </Part>

      <Part {...part("voyage")} about="The season's stops, in order. It shows once there are two. Day 1 of the log is the first stop with a date.">
        <List<Stop> value={d.stops ?? []} onChange={(v) => set("stops", v)} fresh={{ name: "", when: "", date: "", note: "" }} add="+ Add a stop" extra={fromEvents("Add from Team Events", (e) => set("stops", [...(d.stops ?? []), { name: e.title, when: long(e.date, e.end), date: e.date, note: "" }]))}
          draw={(r, up) => <><In v={r.name} set={(v) => up({ name: v })} name="Stop" max={40} /><In v={r.date} set={(v) => up({ date: v, ...(!r.when && isDay(v) ? { when: long(v, v) } : {}) })} name="First day" type="date" w="w-40" /><In v={r.when} set={(v) => up({ when: v })} name="Dates as shown" w="w-40" max={40} /><In v={r.note} set={(v) => up({ note: v })} name="What happened" w="flex-[2] basis-40" max={80} /></>} />
      </Part>
      <Part {...part("game")} about="How the game worked, for people who don't know FRC.">
        <Lab text="A few sentences" htmlFor="s-gt"><textarea id="s-gt" rows={3} maxLength={3000} value={d.game_text ?? ""} onChange={(e) => set("game_text", e.target.value)} className={inputCls} /></Lab>
        <Lab text="Game video" htmlFor="s-gv" hint="A YouTube link, such as FIRST's game animation."><input id="s-gv" value={d.game_video ?? ""} maxLength={300} onChange={(e) => set("game_video", e.target.value)} placeholder="https://www.youtube.com/watch?v=" className={inputCls} /></Lab>
      </Part>
      <Part {...part("log")} about="Each entry is a page in Documentation. Open one to edit it, preview it, or approve it with Show on website.">
        {s.log.length > 0 ? <ul className="!m-0 !list-none overflow-hidden rounded-[10px] border border-[color:var(--t-line)] !p-0">{s.log.map((l) => <DocLine key={l.id} d={l} star={false} sub={`${shortDay(l.on)}${l.subteam ? ` · ${l.subteam}` : ""}`} right={<span className={`text-sm font-semibold ${l.site ? (l.newer ? waitText : okText) : muted}`}>{l.site ? (l.newer ? "Changed since approved" : "✓ Approved") : "Draft"}</span>} />)}</ul> : <Empty>No entries yet.</Empty>}
        <Link data-asks="1" href={`/portal/documentation/new?as=log&season=${s.year}`} onClick={(e) => { if (dirty && !window.confirm("Leave without saving your changes to the season page?")) e.preventDefault(); }} className={`${btnGhost} inline-block`}>+ New log entry</Link>
      </Part>
      <Part {...part("photos")} about={<>{media(s.counts.photos, "photo or video", "photos and videos")} with the season {s.year}. To add more, <Link href={`/portal/documentation/media?season=${s.year}`}>open them in Media</Link>, then use Select and Show on website.</>} />
      <Part {...part("outreach")} about={`Events you list here, and ${media(s.counts.outreach, "doc", "docs")} with the section Outreach.`}>{listed("outreach", "What you did")}</Part>
      <Part {...part("offseason")} about={`Mock Kickoff and other offseason events, and ${media(s.counts.offseason, "doc", "docs")} with the section Offseason.`}>{listed("offseason", "What happened")}</Part>
      <Part {...part("docs")} about={`${media(s.counts.docs, "doc", "docs")} with the season ${s.year}, notebook entries included. Open a doc to approve it.`}>
        <Lab text="A few sentences" htmlFor="s-dt"><textarea id="s-dt" rows={2} maxLength={2000} value={d.docs_text ?? ""} onChange={(e) => set("docs_text", e.target.value)} className={inputCls} /></Lab>
      </Part>
      {pick && <PhotoPick onClose={() => setPick(false)} onPick={(p) => { if (p.mime?.startsWith("video/")) return; set("hero", { media: p.id }); setPick(false); }} />}
    </div>
  );
}
