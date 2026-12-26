"use client";
// The docs attached to something in another app: a task, a training module, a part or a team event.
// Shows nothing for people who can't open Documentation, and nothing when there are none and they can't add any.
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { badgeOf, docHref, type DocRow, type UseApp } from "@/lib/docs";
import { errMsg, rpc } from "@/lib/inventory-client";

interface Data { change: boolean; docs: DocRow[] }
const link = "text-xs font-semibold text-[color:var(--p-accent)] hover:underline";

const Tag = ({ d }: { d: DocRow }) => { const b = badgeOf(d); return <span className="inline-block w-[46px] shrink-0 rounded-[5px] py-1 text-center font-mono text-[10.5px] font-bold leading-none text-white" style={{ background: b.color }}>{b.text}</span>; };

export default function DocsBox({ app, id, wrap, box, head }: { app: UseApp; id: string; /** What goes around it, in the app's own look. */ wrap?: (body: ReactNode) => ReactNode; /** Or just the classes for a box and its "Docs" heading, which a server page can pass. */ box?: string; head?: string }) {
  const [data, setData] = useState<Data | null>(null), [adding, setAdding] = useState(false), [q, setQ] = useState(""), [hits, setHits] = useState<{ q: string; rows: DocRow[] }>({ q: "", rows: [] }), [err, setErr] = useState<string | null>(null);
  const live = useRef(true);
  const load = useCallback(async () => { try { const r = await rpc<Data | null>("doc_on", { p_app: app, p_ref: id }); if (live.current) setData(r); } catch { /* Documentation isn't set up yet, so there's nothing to show */ } }, [app, id]);
  useEffect(() => { live.current = true; Promise.resolve().then(load); return () => { live.current = false; }; }, [load]);
  useEffect(() => {
    if (q.trim().length < 2) return;
    let on = true;
    const t = setTimeout(() => rpc<{ rows: DocRow[] }>("doc_list", { p: { q, limit: 6 } }).then((r) => on && setHits({ q, rows: r.rows }), (e) => on && setErr(errMsg(e))), 250);
    return () => { on = false; clearTimeout(t); };
  }, [q]);
  if (!data || (!data.docs.length && !data.change)) return null;
  const set = async (d: DocRow, on: boolean) => {
    setErr(null);
    try { await rpc("doc_use", { p_app: app, p_ref: id, p_item: d.id, p_on: on }); if (on) { setQ(""); setAdding(false); } await load(); } catch (e) { setErr(errMsg(e)); }
  };
  const found = hits.q === q ? hits.rows.filter((h) => !data.docs.some((d) => d.id === h.id)) : null;
  const body = (
    <div className="min-w-0 basis-full text-sm">
      {data.docs.length > 0 && <ul className="!m-0 grid !list-none gap-1.5 !p-0">{data.docs.map((d) => <li key={d.id} className="flex items-center gap-2"><Tag d={d} /><Link href={docHref(d.code)} className="min-w-0 break-words font-semibold">{d.title}</Link>{data.change && <button type="button" onClick={() => set(d, false)} aria-label={`Take off ${d.title}`} className="px-1.5 py-1 leading-none">×</button>}</li>)}</ul>}
      {data.change && (adding ? (
        <div className="mt-1.5">
          <input type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { setAdding(false); setQ(""); } if (e.key === "Enter") e.preventDefault(); }} placeholder="Find a doc" aria-label="Find a doc" className="portal-surface w-full rounded-[9px] border border-[color:var(--p-border-strong)] bg-[color:var(--p-input-bg)] px-3 py-2 text-sm text-[color:var(--p-text)]" />
          {q.trim().length >= 2 && found && <ul className="!m-0 mt-1 !list-none !p-0">{found.map((d) => <li key={d.id}><button type="button" onClick={() => set(d, true)} className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left hover:bg-[color:var(--p-hint-bg)]"><Tag d={d} /><span className="min-w-0 truncate">{d.title}</span></button></li>)}{!found.length && <li className="px-1.5 py-1.5 text-[color:var(--t-muted)]">Nothing found.</li>}</ul>}
          <button type="button" onClick={() => { setAdding(false); setQ(""); }} className={`${link} mt-1 py-1`}>Cancel</button>
        </div>
      ) : <button type="button" onClick={() => setAdding(true)} className={`${link} ${data.docs.length ? "mt-1" : ""} py-1`}>+ doc</button>)}
      {err && <p role="alert" className="mt-1 text-[color:var(--p-error-text)]">{err}</p>}
    </div>
  );
  return wrap ? wrap(body) : <section className={box}><h2 className={head}>Docs</h2><div className="mt-1.5">{body}</div></section>;
}
