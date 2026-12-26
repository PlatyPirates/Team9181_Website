"use client";
// The public season pages: every season with its state, and what has been approved for them.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { docHref, seasonNow, type DocRow, type PhotoList } from "@/lib/docs";
import { rpc } from "@/lib/inventory-client";
import { approve, retryCopies } from "../website/actions";
import { DocLine, Empty, Sure, dot, useUrls } from "./bits";
import { Page, useLoad, useSave } from "./shell";
import { btnCta, btnGhost, btnSmall, card, errorBox, inputCls, muted, okText, waitText } from "./ui";

type SiteDoc = DocRow & { site_by: string | null; site_at: string | null; newer: boolean; year: number | null; live: boolean; pics: boolean };
interface SeasonLine { year: number; game: string | null; robot: string | null; live: boolean; changed: boolean; live_at: string | null; live_by: string | null; log: number; log_on: number }
const title = "!m-0 font-display !text-lg font-bold text-[color:var(--t-title)]";
const day = (s: string) => new Date(s).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export function Website() {
  return <Page title="Website" sub="The public season pages. Visitors only see seasons you publish, and on them only what someone approved here." need="website"><Inner /></Page>;
}

/** Draft, Live, or Live with changes that aren't out yet. */
export function StateTag({ live, changed }: { live: boolean; changed: boolean }) {
  return <span className={`shrink-0 text-sm font-semibold ${live ? (changed ? waitText : okText) : muted}`}>{live ? (changed ? "● Live, with unpublished changes" : "● Live") : "○ Draft"}</span>;
}

function Seasons() {
  const { data, err, reload } = useLoad("site-admin", () => rpc<SeasonLine[]>("site_admin"));
  const { save, busy, mark } = useSave(), router = useRouter();
  const [year, setYear] = useState<string | null>(null);
  const next = seasonNow();
  return (
    <section className={`${card} overflow-hidden`}>
      <div className="flex flex-wrap items-center justify-between gap-2 p-4"><h2 className={title}>Season pages</h2>
        {year === null ? <button type="button" className={btnGhost} onClick={() => setYear(String(data?.some((s) => s.year === next) ? "" : next))}>+ Add a season</button>
          : <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); save(async () => { await rpc("site_new", { p_year: Number(year) }); await reload(); router.push(`/portal/documentation/website/${year}`); }, ""); }}><input aria-label="Season year" inputMode="numeric" pattern="20\d\d" required value={year} onChange={(e) => setYear(e.target.value)} placeholder="2027" className={`${inputCls} !w-24`} /><button disabled={busy} className={btnCta}>Add</button><button type="button" className={btnGhost} onClick={() => setYear(null)}>Cancel</button></form>}{mark}</div>
      {err && <p className={errorBox}>{err}</p>}
      <ul className="!m-0 !list-none border-t border-[color:var(--t-row-line)] !p-0">{data?.map((s) => (
        <li key={s.year} className="relative flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-[color:var(--t-row-line)] px-4 py-3 last:border-0 hover:bg-[color:var(--p-hint-bg)]">
          <b className="w-12 font-display text-lg text-[color:var(--t-title)]">{s.year}</b>
          <span className="min-w-0 flex-1 basis-40"><Link href={`/portal/documentation/website/${s.year}`} className="font-semibold text-[color:var(--p-text)]! no-underline after:absolute after:inset-0">{dot(s.robot, s.game) || "Nothing written yet"}</Link><span className={`block text-[13px] ${muted}`}>{s.log ? `${s.log_on} of ${s.log} log ${s.log === 1 ? "entry" : "entries"} approved` : "No log entries yet"}{s.live && s.live_at && ` · Published ${day(s.live_at)}${s.live_by ? ` by ${s.live_by}` : ""}`}</span></span>
          <StateTag live={s.live} changed={s.changed} />
        </li>))}</ul>
      {data && !data.length && <Empty>No seasons yet.</Empty>}
    </section>
  );
}

/** Copies that Google wouldn't make or share. */
function Trouble() {
  const { data, reload } = useLoad("site-errors", () => rpc<{ name: string | null; error: string; code: string | null }[]>("site_copy_errors"));
  const { save, busy, mark } = useSave();
  if (!data?.length) return null;
  return (
    <section className={`${card} p-4`}><div className="flex flex-wrap items-center justify-between gap-2"><h2 className={title}>Not on the website yet ({data.length})</h2><span className="flex items-center gap-2">{mark}<button type="button" disabled={busy} className={btnSmall} onClick={() => save(async () => { const r = await retryCopies(); await reload(); return { error: r.error }; }, "✓ Tried again")}>Try again</button></span></div>
      <ul className="!mb-0 mt-2 !list-none space-y-2 !p-0 text-sm">{data.map((d, i) => <li key={i}>{d.code ? <Link href={docHref(d.code)}>{d.name}</Link> : <b>{d.name}</b>}: {d.error}</li>)}</ul></section>
  );
}

function Strip({ title: t, note, site, empty }: { title: string; note: string; site: "todo" | "on"; empty: string }) {
  const { data, err } = useLoad(`site:${site}`, () => rpc<PhotoList>("doc_media", { p: { site, limit: 6, offset: 0 } }));
  const urls = useUrls((data?.rows ?? []).map((p) => p.thumb));
  return (
    <section className={`${card} p-4`}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className={title}>{t}{data && ` (${data.total})`}</h2>{!!data?.total && <Link href={`/portal/documentation/media?site=${site}`} className={btnGhost}>{site === "todo" ? "Review them" : "See them all"}</Link>}</div>
      <p className={`!mb-3 mt-1 text-[13.5px] ${muted}`}>{note}</p>
      {err && <p className={errorBox}>{err}</p>}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">{data?.rows.map((p) => <Link key={p.id} href={`/portal/documentation/d/${p.code}`} aria-label={p.title} className="block aspect-[4/3] overflow-hidden rounded-lg bg-[color:var(--t-chip)]">
        {/* eslint-disable-next-line @next/next/no-img-element -- a private file with a link that changes every hour */}
        {p.thumb && urls[p.thumb] && <img src={urls[p.thumb]} alt="" className="size-full object-cover" />}</Link>)}</div>
      {data && !data.total && <p className={`!mb-0 text-sm ${muted}`}>{empty}</p>}
    </section>
  );
}

function Inner() {
  const { data, err, reload } = useLoad("site-docs", () => rpc<SiteDoc[]>("doc_site_docs"));
  const { save, busy, mark } = useSave();
  const [sure, setSure] = useState<string | null>(null);
  const set = (d: SiteDoc, on: boolean) => save(async () => { const r = await approve([d.id], on, d.pics); setSure(null); await reload(); return { error: r.error ?? r.note }; }, on ? "✓ Approved" : "✓ Taken back");
  return (
    <div className="max-w-4xl space-y-5">
      <Seasons />
      <Trouble />
      <Strip site="todo" title="Photos to review" note="These are marked OK to share but not approved for the website. In Media, use Select to approve several at once." empty="Nothing is waiting." />
      <Strip site="on" title="Approved photos and video" note="Each one shows on the page of its season, so it needs a season label." empty="None yet." />
      <section className={`${card} overflow-hidden`}>
        <div className="p-4"><h2 className={title}>Approved docs and log entries{data && ` (${data.length})`}</h2><p className={`!mb-0 mt-1 text-[13.5px] ${muted}`}>To approve one, open it and use “Show on website”.</p>{mark}</div>
        {err && <p className={errorBox}>{err}</p>}
        <ul className="!m-0 !list-none border-t border-[color:var(--t-row-line)] !p-0">{data?.map((d) => <DocLine key={d.id} d={d} star={false} sub={<>{dot(d.year ? `${d.year} page${d.live ? "" : ", not published"}` : null, d.site_by && `Approved by ${d.site_by}`, d.site_at && day(d.site_at))}{!d.year && <span className={`font-semibold ${waitText}`}> · Needs a season label to show anywhere</span>}{d.newer && <span className={`font-semibold ${waitText}`}> · Changed since</span>}
              {sure === d.id && <span className="relative z-10 mt-2 block"><Sure yes={d.pics ? "Yes, everyone has a release" : "Approve"} busy={busy} onNo={() => setSure(null)} onYes={() => set(d, true)}>Visitors will see it the way it is now.{d.pics && " Does everyone shown in it have a media release?"}</Sure></span>}</>}
          right={<span className="relative z-10 flex gap-2">{d.newer && <button type="button" disabled={busy} className={btnSmall} onClick={() => setSure(d.id)}>Approve again</button>}<button type="button" disabled={busy} className={btnSmall} onClick={() => set(d, false)}>Take back</button></span>} />)}</ul>
        {data && !data.length && <Empty>None yet.</Empty>}
      </section>
    </div>
  );
}
