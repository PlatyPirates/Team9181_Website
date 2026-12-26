"use client";
// The moving parts of the public season pages.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { youtube } from "@/lib/docs";
import { shortDay } from "@/lib/site-seasons";

export const chipCls = (on: boolean) => `cursor-pointer rounded-full border px-2.5 py-1 font-mono text-[0.74rem] font-semibold ${on ? "border-burgundy bg-burgundy text-cream" : "border-gold/60 bg-gold/20 text-maroon-deep hover:bg-gold/40"}`;

/** Jumps between a season's sections, and marks the one on screen. */
export function AnchorBar({ items }: { items: { id: string; label: string }[] }) {
  const [on, setOn] = useState(items[0]?.id), row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const look = () => {
      const at = items.filter((i) => (document.getElementById(i.id)?.getBoundingClientRect().top ?? Infinity) < 180).at(-1)?.id ?? items[0]?.id;
      setOn(at);
      const a = row.current?.querySelector<HTMLElement>(`[href="#${at}"]`);
      if (a && row.current && row.current.scrollWidth > row.current.clientWidth) row.current.scrollLeft = a.offsetLeft - 24;
    };
    look();
    window.addEventListener("scroll", look, { passive: true });
    return () => window.removeEventListener("scroll", look);
  }, [items]);
  return (
    <nav aria-label="On this page" className="sticky top-[75px] z-30 border-b border-maroon-deep/15 bg-parchment-dark max-[960px]:top-[58px]">
      <div ref={row} className="mx-auto flex max-w-[1120px] overflow-x-auto px-6 [scrollbar-width:none] max-[600px]:px-2">
        {items.map((i) => <a key={i.id} href={`#${i.id}`} aria-current={on === i.id ? "true" : undefined} className="shrink-0 px-3.5 py-3 text-[0.9rem] font-semibold text-burgundy no-underline aria-[current=true]:shadow-[inset_0_-3px_0_var(--color-burgundy)]">{i.label}</a>)}
      </div>
    </nav>
  );
}

/** A video that loads its player only after someone presses play. `drive` is the copy anyone may watch. */
export function SiteVideo({ link, drive, still, name, note }: { link?: unknown; drive?: string | null; still?: string | null; name: string; /** Said instead, when it can't play yet. */ note?: string }) {
  const [on, setOn] = useState(false), [bad, setBad] = useState(false), yt = youtube(link), pic = yt?.still ?? still;
  const src = yt ? `${yt.embed}&autoplay=1` : drive ? `https://drive.google.com/file/d/${encodeURIComponent(drive)}/preview` : null;
  if (on && src) return <iframe src={src} title={name} allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" className="aspect-video w-full rounded border-0 bg-black" />;
  return (
    <button type="button" disabled={!src} onClick={() => setOn(true)} aria-label={`Play ${name}`} className="theme-fixed relative block aspect-video w-full cursor-pointer overflow-hidden rounded bg-[#2c0a12] text-cream">
      {/* eslint-disable-next-line @next/next/no-img-element -- served by our own route, sized already */}
      {pic && !bad && <img src={pic} alt="" loading="lazy" onError={() => setBad(true)} className="absolute inset-0 size-full object-cover" />}
      <span aria-hidden className="absolute inset-0 m-auto grid size-16 place-items-center rounded-full bg-gold pl-1 text-2xl text-maroon-deep shadow-lg">▶</span>
      {!src && note && <span className="absolute inset-x-0 bottom-0 bg-black/70 px-3 py-2 text-sm">{note}</span>}
    </button>
  );
}

export interface LogCard { code: string; href: string; day: string; subteam: string | null; title: string; summary: string | null; pic: string | null }
function Chips({ teams, value, onChange }: { teams: string[]; value: string | null; onChange: (v: string | null) => void }) {
  if (teams.length < 2) return null;
  return <div role="group" aria-label="Show entries from" className="flex flex-wrap gap-1.5">{[null, ...teams].map((t) => <button key={t ?? ""} type="button" aria-pressed={value === t} onClick={() => onChange(t)} className={chipCls(value === t)}>{t ?? "All"}</button>)}</div>;
}
const teamsOf = (l: { subteam: string | null }[]) => [...new Set(l.map((x) => x.subteam).filter((x): x is string => !!x))].sort();

/** The newest entries on a season's page. */
export function LogCards({ entries, head, more }: { entries: LogCard[]; head: ReactNode; more: ReactNode }) {
  const [team, setTeam] = useState<string | null>(null);
  const show = entries.filter((e) => !team || e.subteam === team).slice(0, 4);
  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">{head}<Chips teams={teamsOf(entries)} value={team} onChange={setTeam} /></div>
      <div className="grid grid-cols-2 gap-[18px] max-[820px]:grid-cols-1">
        {show.map((e) => (
          <Link key={e.code} href={e.href} className="grid min-h-[130px] grid-cols-[150px_minmax(0,1fr)] overflow-hidden rounded border border-maroon-deep/12 bg-cream text-charcoal no-underline shadow-card transition-transform hover:-translate-y-0.5 hover:text-charcoal max-[480px]:grid-cols-[104px_minmax(0,1fr)]">
            {/* eslint-disable-next-line @next/next/no-img-element -- served by our own route, sized already */}
            <span className="bg-stripes relative">{e.pic && <img src={e.pic} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />}</span>
            <span className="min-w-0 px-5 py-4 max-[480px]:px-3.5">
              <span className="flex flex-wrap items-center gap-2"><span className="font-mono text-[0.75rem] text-burgundy">{e.day}</span>{e.subteam && <Tag>{e.subteam}</Tag>}</span>
              <strong className="mt-1.5 block font-display text-[1.2rem] leading-tight text-maroon-deep">{e.title}</strong>
              {e.summary && <span className="mt-1 line-clamp-3 block text-[0.9rem] leading-normal opacity-75">{e.summary}</span>}
            </span>
          </Link>
        ))}
      </div>
      {more}
    </>
  );
}
export const Tag = ({ children, on }: { children: ReactNode; on?: boolean }) => <span className={`${chipCls(!!on)} pointer-events-none !py-0.5 !text-[0.7rem]`}>{children}</span>;

const Ship = ({ size = 25 }: { size?: number }) => <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M3 15h18l-3 6H6zM12 2v12M12 3l7 9h-7M11 5l-6 7h6" /></svg>;

export interface Read { code: string; day: string; label: string; subteam: string | null; node: ReactNode }
const HEIGHT = 400, GAP = 52;
/** The whole log on one page, oldest first, with a ship that sails between the season's stops as you read. */
export function LogReader({ entries, stops, side }: { entries: Read[]; stops: { name: string; date: string }[]; side: ReactNode }) {
  const [team, setTeam] = useState<string | null>(null), [code, setCode] = useState<string | undefined>(entries[0]?.code);
  const show = useMemo(() => entries.filter((e) => !team || e.subteam === team), [entries, team]);
  useEffect(() => {
    const look = () => {
      const at = show.filter((e) => (document.getElementById(e.code)?.getBoundingClientRect().top ?? Infinity) < window.innerHeight * 0.4).at(-1) ?? show[0];
      // The last entry may be too short to reach the middle of the screen.
      setCode(window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4 ? show.at(-1)?.code : at?.code);
    };
    look();
    window.addEventListener("scroll", look, { passive: true });
    return () => window.removeEventListener("scroll", look);
  }, [show]);
  const n = Math.max(0, show.findIndex((e) => e.code === code)), now = show[n];
  // Stops are spread by date, but never so close that their names touch. The ship moves in between them.
  const marks = useMemo(() => {
    const t = (s: string) => Date.parse(`${s}T12:00:00Z`), days = [...stops.map((s) => t(s.date)), ...entries.map((e) => t(e.day))], from = Math.min(...days), to = Math.max(...days, from + 1);
    const m = stops.map((s) => ({ ...s, t: t(s.date), y: ((t(s.date) - from) / (to - from)) * HEIGHT })).sort((a, b) => a.t - b.t);
    m.forEach((s, i) => { if (i) s.y = Math.max(s.y, m[i - 1]!.y + GAP); });
    const high = Math.max(HEIGHT, m.at(-1)?.y ?? 0), points = [{ t: from, y: 0 }, ...m, ...(m.at(-1) && m.at(-1)!.t >= to ? [] : [{ t: to, y: Math.max(high, (m.at(-1)?.y ?? 0) + GAP) }])];
    const at = (day: string) => { const x = t(day), i = Math.max(1, points.findIndex((p) => p.t >= x)), a = points[i - 1]!, b = points[i] ?? a; return b.t === a.t ? b.y : a.y + ((x - a.t) / (b.t - a.t)) * (b.y - a.y); };
    return { stops: m, high: Math.max(...points.map((p) => p.y)), at };
  }, [stops, entries]);
  const y = now ? marks.at(now.day) : 0;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_270px] gap-[52px] max-[960px]:grid-cols-1">
      <div className="min-w-0">
        <div className="mb-7"><Chips teams={teamsOf(entries)} value={team} onChange={setTeam} /></div>
        {show.map((e) => <section key={e.code} id={e.code} className="mb-12 scroll-mt-28">{e.node}</section>)}
      </div>
      <aside className="max-[960px]:hidden">
        <div className="sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto pb-6 pl-3 pt-1">
          <div className="rounded border border-maroon-deep/12 bg-cream px-6 py-5 shadow-card">
            <span className="font-mono text-[0.76rem] font-semibold uppercase tracking-[0.14em] text-burgundy">The voyage so far</span>
            <p className="m-0 mt-1.5 font-display text-[1.45rem] font-extrabold leading-tight text-maroon-deep" aria-live="off">Entry {n + 1} of {show.length}</p>
            <p className="m-0 mb-6 text-[0.88rem] opacity-75">{now && (now.label === shortDay(now.day) ? now.label : `${now.label}, ${shortDay(now.day)}`)}</p>
            <div aria-hidden className="relative ml-4 border-l-[3px] border-dotted border-fog" style={{ height: marks.high + 24 }}>
              <span className="absolute -left-[3px] top-0 border-l-[3px] border-burgundy transition-[height] duration-500" style={{ height: y }} />
              {marks.stops.map((s, i) => (
                <span key={i} className="absolute -left-[9px] flex items-center gap-3.5" style={{ top: s.y - 8 }}>
                  <i className={`size-[15px] shrink-0 rounded-full border-[2.5px] ${s.y <= y + 1 ? "border-gold bg-burgundy" : "border-fog bg-cream"}`} />
                  <span className={`text-[0.86rem] leading-tight transition-[padding] duration-500 ${Math.abs(s.y - y) < 32 ? "pl-4" : ""}`}><b>{s.name}</b> <span className="whitespace-nowrap opacity-70">{shortDay(s.date)}</span></span>
                </span>
              ))}
              <span className="theme-fixed absolute -left-[23px] grid size-[43px] place-items-center rounded-full bg-burgundy text-gold-light shadow-card transition-[top] duration-500" style={{ top: y - 21 }}><Ship /></span>
            </div>
          </div>
          {side}
        </div>
      </aside>
      <ProgressBar n={n} total={show.length} next={show[n + 1] ? { href: `#${show[n + 1]!.code}`, label: "Next entry" } : null} />
    </div>
  );
}

/** A phone's bar along the bottom: how far along the log this is. */
export function ProgressBar({ n, total, next }: { n: number; total: number; next: { href: string; label: string } | null }) {
  return (
    <div className="theme-fixed fixed inset-x-0 bottom-0 z-40 hidden bg-maroon-deep px-[18px] pb-[max(14px,env(safe-area-inset-bottom))] pt-3 text-parchment max-[960px]:block">
      <div className="flex items-center justify-between gap-4 text-[0.88rem]"><b className="shrink-0">Entry {n + 1} of {total}</b>{next && <a href={next.href} className="truncate text-gold-light hover:text-gold-light">{next.label} →</a>}</div>
      <div className="mt-2 h-1 overflow-hidden rounded bg-parchment/25"><div className="h-full rounded bg-gold transition-[width] duration-300" style={{ width: `${((n + 1) / Math.max(1, total)) * 100}%` }} /></div>
    </div>
  );
}

export interface Shot { id: string; src: string; big: string; name: string; video: boolean; play: string | null; wait?: boolean }
/** Photos and videos in a grid. One opens over the page, with arrows to the next. */
export function Shots({ shots, mosaic }: { shots: Shot[]; /** A big first one and four small ones, for a season's page. */ mosaic?: boolean }) {
  const [at, setAt] = useState<number | null>(null), box = useRef<HTMLDialogElement>(null), s = at === null ? null : shots[at];
  const go = (by: number) => setAt((a) => (a === null ? a : (a + by + shots.length) % shots.length));
  useEffect(() => { const d = box.current; if (d && at !== null && !d.open) d.showModal(); }, [at]);
  const few = mosaic ? shots.slice(0, 5) : shots;
  const arrow = "theme-fixed absolute top-1/2 grid size-11 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-black/60 text-2xl text-white hover:bg-black/80";
  return (
    <>
      <div className={mosaic ? (few.length < 3 ? "grid grid-cols-2 gap-3 [&>*]:h-[300px] max-[600px]:grid-cols-1" : "grid auto-rows-[150px] grid-cols-4 gap-3 max-[700px]:grid-cols-2 [&>*:first-child]:col-span-2 [&>*:first-child]:row-span-2") : "grid grid-cols-4 gap-3 max-[900px]:grid-cols-3 max-[560px]:grid-cols-2 [&>*]:aspect-[4/3]"}>
        {few.map((x, i) => (
          <button key={x.id} type="button" onClick={() => setAt(i)} aria-label={`${x.video ? "Video" : "Photo"}${x.name ? `: ${x.name}` : ""}`} className="bg-stripes group relative min-w-0 cursor-pointer overflow-hidden rounded border-0 p-0">
            {/* eslint-disable-next-line @next/next/no-img-element -- served by our own route, sized already */}
            <img src={mosaic && !i ? x.big : x.src} alt="" loading="lazy" className="absolute inset-0 size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
            {x.video && <span aria-hidden className="theme-fixed absolute inset-0 m-auto grid size-11 place-items-center rounded-full bg-gold pl-0.5 text-maroon-deep">▶</span>}
          </button>
        ))}
      </div>
      <dialog ref={box} onClose={() => setAt(null)} onClick={(e) => e.target === box.current && box.current.close()} onKeyDown={(e) => { if (e.key === "ArrowRight") go(1); if (e.key === "ArrowLeft") go(-1); }} aria-label="Photo"
        className="m-auto w-[min(1100px,96vw)] max-w-none bg-transparent p-0 text-white backdrop:bg-black/85">
        {s && <div className="relative">
          {s.video ? <SiteVideo key={s.id} drive={s.play} still={s.big} name={s.name || "video"} note="It plays here once its copy for visitors is ready." />
            // eslint-disable-next-line @next/next/no-img-element -- served by our own route, sized already
            : <img src={s.big} alt={s.name || "Team photo"} className="mx-auto block max-h-[82vh] max-w-full rounded object-contain" />}
          {shots.length > 1 && !s.video && <><button type="button" aria-label="Previous" onClick={() => go(-1)} className={`${arrow} left-2`}>‹</button><button type="button" aria-label="Next" onClick={() => go(1)} className={`${arrow} right-2`}>›</button></>}
          <div className="flex items-center justify-between gap-4 py-3 text-[0.92rem]"><span>{s.name}</span><span className="flex shrink-0 items-center gap-4">{s.video && shots.length > 1 && <button type="button" onClick={() => go(1)} className="cursor-pointer underline">Next</button>}<span className="opacity-70">{at! + 1} of {shots.length}</span><button type="button" onClick={() => box.current?.close()} className="cursor-pointer underline">Close</button></span></div>
        </div>}
      </dialog>
    </>
  );
}
