"use client";
// Browse by topic, and search. One page, because both show the same list with the same filters.
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { KINDS, TYPES, docHref, label, seasonLabel, type DocList, type DocRow } from "@/lib/docs";
import { rpc } from "@/lib/inventory-client";
import { Badge, CheckMark, DocLine, Empty, Hit, Star, dot, metaLine, useMeta } from "./bits";
import { Ask, AskLine } from "./Ask";
import { Page, useDocs, useLoad } from "./shell";
import { btnCta, btnGhost, card, errorBox, inputCls, lbl, muted } from "./ui";

const BASE = "/portal/documentation";
export interface BrowseArgs { q?: string; topic?: string; season?: string; type?: string; kind?: string; subteam?: string; checked?: string; sort?: string; find?: string }
type Filter = "season" | "type" | "kind" | "subteam";

export function Browse({ init }: { init: BrowseArgs }) {
  const { boot, can, tops, under, topic, topicPath } = useDocs();
  const [a, setA] = useState<BrowseArgs>({ ...init, find: undefined });
  const [text, setText] = useState(init.q ?? "");
  const [more, setMore] = useState<{ key: string; rows: DocRow[] }>({ key: "", rows: [] });
  const [filters, setFilters] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const meta = useMeta();
  const set = (p: Partial<BrowseArgs>) => setA((o) => ({ ...o, ...p }));
  useEffect(() => { if (init.find) box.current?.focus(); }, [init.find]);
  useEffect(() => { const t = setTimeout(() => setA((o) => ((o.q ?? "") === text.trim() ? o : { ...o, q: text.trim() || undefined })), 250); return () => clearTimeout(t); }, [text]);
  const args = Object.fromEntries(Object.entries(a).filter(([, v]) => v)) as Record<string, string>, key = JSON.stringify(args);
  // The address keeps up, so Back and a shared link both work.
  useEffect(() => { const q = new URLSearchParams(JSON.parse(key) as Record<string, string>).toString(); window.history.replaceState(null, "", `${BASE}/browse${q ? `?${q}` : ""}`); }, [key]);
  const load = (offset: number) => rpc<DocList>("doc_list", { p: { ...args, checked: a.checked === "1", limit: 30, offset } });
  const { data, err, busy } = useLoad(key, () => load(0), true);
  // Remember what people search for, once they've stopped typing.
  const hits = data?.total ?? 0, loose = !!data?.loose;
  useEffect(() => { if (!a.q || a.q.length < 3 || busy || !data) return; const q = a.q, t = setTimeout(() => { rpc("doc_log_search", { p_q: q, p_found: hits > 0 && !loose }).catch(() => undefined); }, 2500); return () => clearTimeout(t); }, [a.q, busy, hits, loose, data]);
  const on = (["season", "type", "kind", "subteam"] as const).filter((f) => a[f]).length + Number(!!a.checked);
  // Nothing has every word, and no filter is hiding anything: offer to ask for it.
  const missing = !!a.q && a.q.length >= 3 && !!data && !busy && !on && !a.topic && (!hits || loose);
  const rows = [...(data?.rows ?? []), ...(more.key === key ? more.rows : [])];
  const here = a.topic ? topic(a.topic) : undefined, up = here?.parent ? topic(here.parent) : undefined;

  const group = (f: Filter, title: string, name: (k: string) => string) => {
    const counts = data?.facets[f] ?? {}, keys = [...new Set([...Object.keys(counts), ...(a[f] ? [a[f]] : [])])].sort((x, y) => (f === "season" ? Number(y) - Number(x) : (counts[y] ?? 0) - (counts[x] ?? 0)));
    return keys.length > 0 && (
      <fieldset className="!m-0 !mb-5 !border-0 !p-0"><legend className={`${lbl} mb-1.5`}>{title}</legend>
        {keys.map((k) => <label key={k} className="flex cursor-pointer items-center gap-2.5 py-1 text-[13.5px]"><input type="checkbox" checked={a[f] === k} onChange={() => set({ [f]: a[f] === k ? undefined : k })} className="size-4 accent-[color:var(--p-cta-bg)]" /><span className="min-w-0 flex-1">{name(k)}</span><span className="font-mono text-xs text-[color:var(--t-muted)]">{counts[k] ?? 0}</span></label>)}
      </fieldset>
    );
  };
  const topicBtn = (id: string | undefined, name: string, n: number, deep: boolean): ReactNode => (
    <button key={id ?? "all"} type="button" aria-current={a.topic === id ? "true" : undefined} onClick={() => set({ topic: id })}
      className={`flex w-full items-baseline justify-between gap-2 rounded-[9px] py-2 pr-3 text-left text-sm ${deep ? "pl-7" : "pl-3 font-bold"} ${a.topic === id ? "bg-[color:var(--p-cta-bg)] font-bold text-[color:var(--p-cta-text)]" : `hover:bg-[color:var(--t-band)] ${deep ? "" : "text-[color:var(--t-title)]"}`}`}>
      <span className="min-w-0 break-words">{name}</span><span className="font-mono text-xs opacity-75">{n}</span></button>
  );
  const filterBox = <div className="space-y-4">{group("season", "Season", (k) => seasonLabel(Number(k)))}{group("type", "Type", (k) => label(TYPES, k))}{group("kind", "Kind", (k) => label(KINDS, k))}{group("subteam", "Sub-team", (k) => k)}
    <label className="flex cursor-pointer items-center gap-2.5 text-[13.5px]"><input type="checkbox" checked={!!a.checked} onChange={() => set({ checked: a.checked ? undefined : "1" })} className="size-4 accent-[color:var(--p-cta-bg)]" />Checked only</label></div>;

  return (
    <Page searching={!!a.q || !!init.find}>
      <div className="grid grid-cols-1 gap-x-7 md:grid-cols-[210px_minmax(0,1fr)]">
        <aside className="max-md:hidden">
          {!a.q && <><div className={`${lbl} mb-2 mt-1.5`}>Topics</div><nav aria-label="Topics" className="mb-6">{topicBtn(undefined, "All docs", boot.total, false)}
            {tops.map((t) => [topicBtn(t.id, t.name, t.n, false), ...(a.topic === t.id || here?.parent === t.id ? under(t.id).map((u) => topicBtn(u.id, u.name, u.n, true)) : [])])}</nav></>}
          {filterBox}
        </aside>
        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              {up && <button type="button" onClick={() => set({ topic: up.id })} className={`text-[13px] ${muted} hover:underline`}>{up.name}</button>}
              <h1 className="!m-0 font-display !text-[28px] font-extrabold leading-tight text-[color:var(--t-title)]">{a.q ? "Search" : here?.name ?? "All docs"}</h1>
            </div>
            {can("write") && !a.q && <Link href={`${BASE}/new${a.topic ? `?topic=${a.topic}` : ""}`} className={`${btnCta} max-md:hidden`}>+ Add a doc{here ? " here" : ""}</Link>}
          </div>
          <div className="relative"><input ref={box} type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={here ? `Search in ${here.name}` : "Search docs"} aria-label="Search docs" className={`${inputCls} rounded-xl! border-2! px-4! py-3! text-base! focus:border-[color:var(--p-accent)]!`} /></div>
          <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-2 md:hidden">
            <select aria-label="Topic" value={a.topic ?? ""} onChange={(e) => set({ topic: e.target.value || undefined })} className={inputCls}><option value="">All topics ({boot.total})</option>
              {tops.flatMap((t) => [<option key={t.id} value={t.id}>{t.name} ({t.n})</option>, ...under(t.id).map((u) => <option key={u.id} value={u.id}>{`\u00a0\u00a0\u00a0${u.name} (${u.n})`}</option>)])}</select>
            <button type="button" aria-expanded={filters} onClick={() => setFilters(!filters)} className={btnGhost}>Filters{on ? ` (${on})` : ""}</button>
          </div>
          {filters && <div className={`${card} mt-2 p-3.5 md:hidden`}>{filterBox}</div>}
          {missing && <Ask key={a.q} q={a.q!} />}
          <div className="my-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[13.5px] text-[color:var(--t-muted)]">
            <span role="status">{!data ? "Loading…" : missing ? (hits ? "Close to it" : "") : data.loose ? `Nothing has all of those words. ${data.total} ${data.total === 1 ? "doc has" : "docs have"} some of them` : `${data.total} ${data.total === 1 ? "doc" : "docs"}${a.q ? ", best first" : ""}`}{a.q && here ? ` in ${topicPath(here.id)}` : ""}</span>
            {!a.q && <select aria-label="Order" value={a.sort ?? ""} onChange={(e) => set({ sort: e.target.value || undefined })} className="!w-auto border-0 bg-transparent text-[13px] text-[color:var(--t-muted)]"><option value="">Newest first</option><option value="title">A to Z</option></select>}
          </div>
          {err && <p role="alert" className={errorBox}>{err}</p>}
          <div className={busy && data ? "opacity-60 transition-opacity" : ""}>
            {a.q ? rows.map((d) => (
              <article key={d.id} className={`${card} relative mb-2.5 flex gap-3.5 p-3.5 hover:bg-[color:var(--p-hint-bg)]`}>
                <span className="pt-0.5"><Badge d={d} /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3"><Link href={docHref(d.code)} className="break-words text-base font-bold leading-snug text-[color:var(--t-title)]! no-underline after:absolute after:inset-0 hover:underline">{d.title}</Link><CheckMark d={d} /></div>
                  {(d.hit || d.summary) && <p className="!mb-1.5 !mt-1 break-words text-sm leading-relaxed">{d.hit ? <Hit text={d.hit} /> : d.summary}</p>}
                  <div className="text-[12.5px] text-[color:var(--t-muted)]">{dot(label(TYPES, d.type), meta.topics(d), meta.site(d) ?? d.owner ?? d.by, seasonLabel(d.season))}</div>
                </div>
                <span className="relative z-[1] -mr-2 -mt-1.5"><Star d={d} /></span>
              </article>
            )) : rows.length > 0 && <ul className={`${card} !m-0 !list-none overflow-hidden !p-0`}>{rows.map((d) => <DocLine key={d.id} d={d} sub={metaLine(d, meta.site(d)) || meta.topics(d) || "No labels yet"} right={<CheckMark d={d} />} />)}</ul>}
          </div>
          {data && !rows.length && !missing && <div className={card}><Empty>{a.q ? `Nothing here matches “${a.q}”. Try fewer words, or a different one.` : on ? "Nothing matches those filters." : "Nothing in this topic yet."}{(on > 0 || (a.q && a.topic)) && <> <button type="button" className="font-semibold text-[color:var(--p-accent)] underline" onClick={() => setA({ q: a.q })}>Clear the filters</button></>}</Empty></div>}
          {data && rows.length < data.total && <div className="py-3 text-center"><button type="button" className={btnGhost} onClick={async () => { const r = await load(rows.length).catch(() => null); if (r) setMore({ key, rows: [...(more.key === key ? more.rows : []), ...r.rows] }); }}>Show {Math.min(30, data.total - rows.length)} more</button></div>}
          {a.q && a.q.length >= 3 && !missing && !busy && hits > 0 && <AskLine key={a.q} q={a.q} />}
          {!!data?.photos && a.q && <p className="mt-3 text-sm"><Link href={`${BASE}/media?q=${encodeURIComponent(a.q)}`}>{data.photos} {data.photos === 1 ? "photo or video matches" : "photos and videos match"} too</Link></p>}
        </div>
      </div>
    </Page>
  );
}
