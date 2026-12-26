"use client";
// The notebook laid out for paper: a cover, a list of entries, then each entry, oldest first. The browser's own
// print window makes the PDF, so nothing is sent anywhere.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { docHref, shortName, type NotebookData } from "@/lib/docs";
import { rpc } from "@/lib/inventory-client";
import { Badge, Empty } from "./bits";
import { DocBody } from "./DocBody";
import { subteamColor } from "./Notebook";
import { Page, useLoad } from "./shell";
import { btnCta, card, errorBox, inputCls, lbl, muted } from "./ui";

const long = (d: string) => new Date(`${d}T12:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
const short = (d: string) => new Date(`${d}T12:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export function NotebookPrint({ season, subteam: first }: { season?: number; subteam?: string }) {
  const [subteam, setSubteam] = useState(first ?? ""), [from, setFrom] = useState(""), [to, setTo] = useState(""), [checked, setChecked] = useState(false), [names, setNames] = useState<"short" | "none">("short");
  const [ready, setReady] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  const args = { season: season ?? null, subteam: subteam || null, from: from || null, to: to || null, checked, all: true }, key = JSON.stringify(args);
  const { data, err, busy } = useLoad(key, () => rpc<NotebookData | null>("doc_notebook", { p: args }), true);
  // Printing waits for the pictures, because a print window only shows what has already loaded.
  useEffect(() => {
    const t = setInterval(() => { const el = sheet.current; setReady(!!el && !el.querySelector(".animate-pulse") && [...el.querySelectorAll("img")].every((i) => i.complete)); }, 300);
    return () => clearInterval(t);
  }, []);
  const rows = data?.rows ?? [], who = (n: string | null) => (names === "short" ? shortName(n) : "");
  const field = (id: string, text: string, el: React.ReactNode) => <div className="min-w-0"><label htmlFor={id} className={`${lbl} mb-1 block`}>{text}</label>{el}</div>;
  return (
    <Page>
      <div className="mb-5 max-w-[900px] print:hidden">
        <p className="!mb-2 text-[13.5px]"><Link href="/portal/documentation/notebook" className="text-[color:var(--t-muted)]! no-underline hover:underline">‹ Engineering notebook</Link></p>
        <div className={`${card} p-4`}>
          <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:grid-cols-4">
            {field("nb-sub", "Sub-team", <select id="nb-sub" value={subteam} onChange={(e) => setSubteam(e.target.value)} className={inputCls}><option value="">Everyone</option>{[...new Set([...(data?.subteams ?? []), ...(subteam ? [subteam] : [])])].map((s) => <option key={s}>{s}</option>)}</select>)}
            {field("nb-from", "From", <input id="nb-from" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={inputCls} />)}
            {field("nb-to", "To", <input id="nb-to" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={inputCls} />)}
            {field("nb-names", "Names", <select id="nb-names" value={names} onChange={(e) => setNames(e.target.value as typeof names)} className={inputCls}><option value="short">First name, last initial</option><option value="none">No names</option></select>)}
          </div>
          <label className="mt-3 flex cursor-pointer items-center gap-2.5 text-sm"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="size-4 accent-[color:var(--p-cta-bg)]" />Only entries a mentor or Lead has checked</label>
          <div className="mt-3.5 flex flex-wrap items-center gap-3">
            <button type="button" disabled={!ready || busy || !rows.length} onClick={() => window.print()} className={btnCta}>{!ready || busy ? "Getting the pictures…" : "Save as PDF or print"}</button>
            <span className={`min-w-0 flex-[1_1_14rem] text-[13px] ${muted}`}>In the print window, pick “Save as PDF”. Names written inside an entry or shown in a photo stay as they are, so look it over before you hand it out.</span>
          </div>
        </div>
      </div>
      {err && <p role="alert" className={errorBox}>{err}</p>}
      {data && !rows.length && <div className={`${card} max-w-[900px]`}><Empty>No entries fit that.</Empty></div>}
      {data && rows.length > 0 && (
        <div ref={sheet} className={`${card} doc-print doc-book max-w-[900px] px-5 py-8 sm:px-12`}>
          <section className="doc-cover">
            <p className="!m-0 font-mono text-sm uppercase tracking-[0.14em]">FIRST Robotics Competition · Team 9181</p>
            <h1 className="!mb-2 !mt-3 font-display !text-[44px] font-extrabold leading-tight text-[color:var(--t-title)]">Engineering Notebook</h1>
            <p className="!m-0 text-xl">Platy Pirates, {data.season} season{subteam ? `, ${subteam}` : ""}</p>
            <p className={`!mb-0 mt-2 ${muted}`}>{rows.length === 1 ? short(rows[0]!.on) : `${rows.length} entries, ${short(rows[0]!.on)} to ${short(rows.at(-1)!.on)}`}</p>
          </section>
          <section className="doc-contents mt-10">
            <h2 className="!mb-3 !mt-0 font-display !text-2xl font-bold text-[color:var(--t-title)]">Entries</h2>
            <ol className="!m-0 !list-none !p-0 text-[14.5px]">
              {rows.map((d) => <li key={d.id} className="flex gap-4 border-b border-[color:var(--t-row-line)] py-1.5"><span className="w-[104px] shrink-0">{short(d.on)}</span><a href={`#e-${d.code}`} className="min-w-0 flex-1 break-words font-semibold text-inherit! no-underline">{d.title}</a><span className="shrink-0">{d.subteam}</span></li>)}
            </ol>
          </section>
          {rows.map((d) => (
            <article key={d.id} id={`e-${d.code}`} className="doc-entry mt-12 border-t-[3px] pt-4" style={{ borderColor: subteamColor(d.subteam) }}>
              <p className="!m-0 text-sm font-semibold">{[long(d.on), d.subteam, who(d.author)].filter(Boolean).join(" · ")}</p>
              <h2 className="!mb-1 !mt-1 break-words font-display !text-[26px] font-bold leading-tight text-[color:var(--t-title)]">{d.title}</h2>
              {d.summary && <p className="!mb-3 !mt-0 text-base">{d.summary}</p>}
              {d.body ? <DocBody doc={d.body} now /> : <p className="flex items-center gap-2 text-sm"><Badge d={d} />This entry is a file in Google Drive, so print it from there: <Link href={docHref(d.code)}>open it</Link></p>}
            </article>
          ))}
        </div>
      )}
    </Page>
  );
}
