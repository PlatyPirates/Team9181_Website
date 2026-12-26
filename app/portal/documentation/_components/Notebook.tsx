"use client";
// The engineering notebook: every doc whose type is Notebook entry, by the day of the work.
import Link from "next/link";
import { useState, type CSSProperties } from "react";
import FileImage from "@/components/FileImage";
import { docHref, shortName, type Entry, type NotebookData, type Rich } from "@/lib/docs";
import { picturesIn } from "@/lib/docs-markdown";
import { rpc } from "@/lib/inventory-client";
import { Badge, CheckMark, Empty, useUrls } from "./bits";
import { VideoStill, pictureSrc } from "./DocBody";
import { Page, useDocs, useLoad } from "./shell";
import { btnCta, btnGhost, card, errorBox, muted } from "./ui";

const BASE = "/portal/documentation";
const COLORS: Record<string, string> = { Mechanical: "#0f766e", Electrical: "#7c3aed", Programming: "#1d4ed8", Business: "#a16207", Competition: "#15803d" };
export const subteamColor = (s: string | null) => COLORS[s ?? ""] ?? "#6b1e2a";
export const monthName = (m: string) => new Date(`${m}-15T12:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });

/** The first words of an entry, for the list. */
function words(n: Rich | null, max = 400): string {
  let out = "";
  const walk = (x: Rich) => {
    if (out.length > max || x.type === "picture") return;
    if (x.text) out += x.text;
    x.content?.forEach(walk);
    if (["paragraph", "heading", "listItem", "hardBreak"].includes(x.type) && !/\s$/.test(out)) out += x.type === "heading" ? ": " : " ";
  };
  if (n) walk(n);
  return out.trim().slice(0, max);
}

export function Notebook() {
  const { boot, can } = useDocs();
  const [season, setSeason] = useState<number | null>(null), [subteam, setSubteam] = useState<string | null>(null), [month, setMonth] = useState<string | null>(null);
  const { data, err, busy } = useLoad(`${season}|${subteam}|${month}`, () => rpc<NotebookData | null>("doc_notebook", { p: { season, subteam, month } }), true);
  const urls = useUrls((data?.rows ?? []).flatMap((d) => picturesIn(d.body ?? { type: "doc" }).slice(0, 3).map((a) => (typeof a.path === "string" ? a.path : null))));
  const pick = (s: string | null) => { setSubteam(s); setMonth(null); };
  const select = "portal-surface cursor-pointer rounded-xl border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] px-3 py-2 text-[13px] font-bold text-[color:var(--p-accent)]";
  const query = new URLSearchParams({ ...(data ? { season: String(data.season) } : {}), ...(subteam ? { subteam } : {}) }).toString();
  const teams = [...new Set([...(data?.subteams ?? []), ...(subteam ? [subteam] : [])])];
  return (
    <Page over={data ? `${data.season} season · ${data.total} ${data.total === 1 ? "entry" : "entries"}` : "\u00a0"} title="Engineering notebook"
      actions={<>{!!data?.total && <Link href={`${BASE}/notebook/print?${query}`} className={btnGhost}>Export PDF</Link>}{can("write") && <Link href={`${BASE}/new?as=notebook`} className={btnCta}>+ New entry</Link>}</>}>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Sub-team" className="flex flex-wrap gap-2">
          {teams.length > 0 && [null, ...teams].map((s) => <button key={s ?? "all"} type="button" aria-pressed={subteam === s} onClick={() => pick(s)} className={subteam === s ? btnCta : btnGhost}>{s ?? "Everyone"}</button>)}
        </div>
        <div className="flex flex-wrap gap-2">
          {!!data && (data.seasons.length > 1 || season !== null) && <select aria-label="Season" value={data.season} onChange={(e) => { setSeason(Number(e.target.value)); setMonth(null); }} className={select}>{[...new Set([...data.seasons, data.season])].sort((a, b) => b - a).map((s) => <option key={s} value={s}>{s} season</option>)}</select>}
          {!!data?.months.length && <select aria-label="Month" value={data.month ?? ""} onChange={(e) => setMonth(e.target.value)} className={select}>{data.months.map((m) => <option key={m.m} value={m.m}>{monthName(m.m)} ({m.n})</option>)}</select>}
        </div>
      </div>
      {err && <p role="alert" className={errorBox}>{err}</p>}
      {!data && !err && <p className={muted}>Loading…</p>}
      {data && !data.rows.length && <div className={`${card} max-w-[1180px]`}><Empty>{subteam ? `${subteam} has no entries this season.` : `No entries for ${data.season} yet.`}{can("write") && ` Write what you worked on, what you tried and how it went${boot.me ? ", with a photo or two" : ""}.`}</Empty></div>}
      <ol className={`!m-0 max-w-[1180px] !list-none space-y-5 !p-0 ${busy && data ? "opacity-60 transition-opacity" : ""}`}>
        {data?.rows.map((d, i) => <EntryCard key={d.id} d={d} urls={urls} first={d.on !== data.rows[i - 1]?.on} />)}
      </ol>
    </Page>
  );
}

function EntryCard({ d, urls, first }: { d: Entry; urls: Record<string, string>; /** The first one of its day shows the date. */ first: boolean }) {
  const day = new Date(`${d.on}T12:00`), pics = picturesIn(d.body ?? { type: "doc" }), text = d.summary || words(d.body), by = shortName(d.author);
  return (
    <li className="grid grid-cols-1 gap-x-5 gap-y-1.5 sm:grid-cols-[78px_minmax(0,1fr)]">
      <div className={`flex items-baseline gap-2 sm:block sm:pt-4 sm:text-center ${first ? "" : "max-sm:hidden sm:invisible"}`}>
        <div className="text-[13px] font-semibold uppercase tracking-[0.05em] text-[color:var(--t-muted)]">{day.toLocaleDateString("en-US", { weekday: "short" })}</div>
        <div className="font-display text-2xl font-extrabold leading-none text-[color:var(--t-title)] sm:text-[34px]"><span className="sr-only">{day.toLocaleDateString("en-US", { month: "long" })} </span>{day.getDate()}</div>
      </div>
      <article className={`${card} relative min-w-0 border-l-[6px] !border-l-[color:var(--c)] px-4 py-4 hover:bg-[color:var(--p-hint-bg)] sm:px-5`} style={{ "--c": subteamColor(d.subteam) } as CSSProperties}>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <span className="flex items-center gap-2">{d.kind !== "page" && <Badge d={d} />}{d.subteam && <span className="tsk-tint rounded-full px-2.5 py-0.5 text-xs font-semibold">{d.subteam}</span>}</span><CheckMark d={d} />
        </div>
        <Link href={docHref(d.code)} className="mt-1 block break-words font-display text-[21px] font-bold leading-snug text-[color:var(--t-title)]! no-underline after:absolute after:inset-0 hover:underline">{d.title}</Link>
        {text && <p className="!mb-0 !mt-1 line-clamp-3 break-words text-[15px] leading-relaxed">{text}</p>}
        {pics.length > 0 && (
          <div className="mt-3 grid grid-cols-3 gap-2 sm:max-w-[690px] sm:gap-3">
            {pics.slice(0, 3).map((a, i) => { const src = pictureSrc(a, urls); return (
              <div key={i} className="relative aspect-[5/3] overflow-hidden rounded-[10px] bg-[color:var(--t-chip)]">
                {src && (a.video ? <VideoStill src={src} className="absolute inset-0 size-full object-cover" /> : <FileImage src={src} alt={typeof a.alt === "string" && a.alt ? a.alt : "Picture"} loading="lazy" className="absolute inset-0 size-full object-cover" />)}
                {!!a.video && <span aria-hidden className="absolute inset-0 m-auto grid size-9 place-items-center rounded-full bg-black/65 pl-0.5 text-sm text-white">▶</span>}
                {i === 2 && pics.length > 3 && <span className="absolute inset-0 grid place-items-center bg-black/50 text-lg font-bold text-white">+{pics.length - 3}</span>}
              </div>
            ); })}
          </div>
        )}
        {by && <p className={`!mb-0 mt-2.5 text-[13.5px] ${muted}`}>{by}</p>}
      </article>
    </li>
  );
}
