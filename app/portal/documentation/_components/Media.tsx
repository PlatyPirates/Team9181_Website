"use client";
// Photos, video, albums and logos: search, filters, and labeling many at once.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Sheet } from "@/app/portal/inventory/_components/ui";
import { putFile } from "@/lib/drive-upload";
import { finishMediaUpload, startMediaUpload } from "@/app/portal/events/actions";
import { Seg } from "@/components/portal/look";
import useNarrowScreen from "@/components/useNarrowScreen";
import type { Album, DocFull, EventRef, Photo, PhotoList } from "@/lib/docs";
import { errMsg, rpc } from "@/lib/inventory-client";
import { finishMedia, startMedia } from "../actions";
import { approve } from "../website/actions";
import { Empty, EventPick, SeasonPick, Sure, WordsPick, useUrls } from "./bits";
import { AlbumPick, PhotoPanel } from "./PhotoPanel";
import { Page, useDocs, useLoad, useSave } from "./shell";
import { Tile } from "./Tile";
import { btnCta, btnGhost, btnSmall, card, errorBox, inputCls, lbl, muted } from "./ui";

const BASE = "/portal/documentation/media";
export interface MediaArgs { q?: string; view?: string; album?: string; tag?: string; season?: string; event?: string; what?: string; share?: string; site?: string; add?: string }

const month = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", year: "numeric" });
/** Photos in a row that belong together: one event, or one Drive folder. */
function groups(rows: Photo[]): { key: string; title: string; sub: string; rows: Photo[] }[] {
  const out: { key: string; title: string; sub: string; rows: Photo[] }[] = [];
  for (const p of rows) {
    const key = p.event ? `e${p.event.id}` : `f${p.place}`, last = out.at(-1);
    if (last?.key === key) { last.rows.push(p); continue; }
    out.push({ key, title: p.event?.title ?? (p.place || "Other"), sub: [p.event?.type, p.event ? month(p.event.at) : p.taken && month(p.taken)].filter(Boolean).join(" · "), rows: [p] });
  }
  return out;
}

export function Media({ init }: { init: MediaArgs }) {
  const { can } = useDocs();
  const view = init.view === "albums" || init.view === "logos" ? init.view : "photos";
  // Saving an event photo refreshes the page, so an upload in progress must not depend on the address.
  const [adding, setAdding] = useState(!!init.add), [asked, setAsked] = useState(init.add);
  if (init.add !== asked) { setAsked(init.add); if (init.add) setAdding(true); }
  const tabs = <Seg label="Show" active={init.album ? "albums" : view} items={[{ key: "photos", label: "Photos and video", href: BASE }, { key: "albums", label: "Albums", href: `${BASE}?view=albums` }, { key: "logos", label: "Logos", href: `${BASE}?view=logos` }]} />;
  const [n, setN] = useState(0);
  return (
    <Page title="Media" actions={<>{tabs}{can("write") && <button type="button" className={btnCta} onClick={() => setAdding(true)}>+ Upload</button>}</>}>
      {view === "albums" && !init.album ? <Albums /> : <Photos key={JSON.stringify([n, { ...init, add: undefined }])} init={init} logos={view === "logos"} />}
      {adding && <Upload onClose={(done) => { setAdding(false); if (done) setN(n + 1); }} />}
    </Page>
  );
}

function Photos({ init, logos }: { init: MediaArgs; logos: boolean }) {
  const { boot, can } = useDocs();
  const phone = useNarrowScreen("(max-width: 1023px)");
  const [a, setA] = useState<MediaArgs>({ ...init, add: undefined }), [text, setText] = useState(init.q ?? "");
  const [extra, setExtra] = useState<{ key: string; rows: Photo[] }>({ key: "", rows: [] });
  const [open, setOpen] = useState<string | null>(null), [picking, setPicking] = useState(false), [picked, setPicked] = useState<Set<string>>(new Set());
  const last = useRef<string | null>(null);
  const set = (p: Partial<MediaArgs>) => setA((o) => ({ ...o, ...p }));
  useEffect(() => { const t = setTimeout(() => setA((o) => ((o.q ?? "") === text.trim() ? o : { ...o, q: text.trim() || undefined })), 250); return () => clearTimeout(t); }, [text]);
  const args = Object.fromEntries(Object.entries(a).filter(([, v]) => v)) as Record<string, string>, key = JSON.stringify(args);
  useEffect(() => { const q = new URLSearchParams(JSON.parse(key) as Record<string, string>).toString(); window.history.replaceState(null, "", `${BASE}${q ? `?${q}` : ""}`); }, [key]);
  const load = (offset: number) => rpc<PhotoList>("doc_media", { p: { q: a.q, season: a.season, event: a.event, what: a.what, tag: a.tag, album: a.album, site: a.site, share: a.share === "1", ...(a.album || a.site ? {} : { logos }), limit: 60, offset } });
  const { data, err, busy, reload } = useLoad(key, () => load(0), true);
  const rows = [...(data?.rows ?? []), ...(extra.key === key ? extra.rows : [])], urls = useUrls(rows.map((p) => p.thumb));
  const again = async () => { setExtra({ key: "", rows: [] }); await reload(); };
  const tap = (p: Photo, e: MouseEvent) => {
    if (!picking) { setOpen(open === p.code && !phone ? null : p.code); return; }
    const next = new Set(picked), from = rows.findIndex((x) => x.id === last.current), to = rows.findIndex((x) => x.id === p.id);
    if (e.shiftKey && from >= 0) rows.slice(Math.min(from, to), Math.max(from, to) + 1).forEach((x) => next.add(x.id)); else if (next.has(p.id)) next.delete(p.id); else next.add(p.id);
    last.current = p.id; setPicked(next);
  };
  const pill = "portal-surface max-w-full rounded-xl border border-[color:var(--t-band-line)] bg-[color:var(--p-surface)] px-3 py-1.5 text-[13px] font-semibold text-[color:var(--p-accent)]";
  const on = (v: unknown) => (v ? "bg-[color:var(--p-cta-bg)]! text-[color:var(--p-cta-text)]!" : "");
  const panel = open && <Detail key={open} code={open} onChange={again} />;
  return (
    <div className={`grid grid-cols-1 gap-6 ${open && !phone ? "lg:grid-cols-[minmax(0,1fr)_330px]" : ""}`}>
      <div className="min-w-0">
        {a.album && <AlbumHead id={a.album} />}
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={logos ? "Search logos" : "Search by event, tag, date or file name"} aria-label="Search media" className={`${inputCls} rounded-xl! border-2! px-4! py-3! text-base! focus:border-[color:var(--p-accent)]!`} />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {!logos && <>
            <select aria-label="Season" value={a.season ?? ""} onChange={(e) => set({ season: e.target.value || undefined })} className={`${pill} ${on(a.season)}`}><option value="">Season: any</option>{(data?.seasons ?? []).slice().sort((x, y) => y - x).map((s) => <option key={s}>{s}</option>)}</select>
            <select aria-label="Event" value={a.event ?? ""} onChange={(e) => set({ event: e.target.value || undefined })} className={`${pill} ${on(a.event)}`}><option value="">Event: any</option>{data?.events.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}</select>
            <select aria-label="Photo or video" value={a.what ?? ""} onChange={(e) => set({ what: e.target.value || undefined })} className={`${pill} ${on(a.what)}`}><option value="">Photo or video</option><option value="image">Photos</option><option value="video">Video</option></select></>}
          {!!data?.tags.length && <select aria-label="Tag" value={a.tag ?? ""} onChange={(e) => set({ tag: e.target.value || undefined })} className={`${pill} ${on(a.tag)}`}><option value="">Tags</option>{data.tags.map((t) => <option key={t}>{t}</option>)}</select>}
          <button type="button" aria-pressed={!!a.share} onClick={() => set({ share: a.share ? undefined : "1" })} className={`${pill} ${on(a.share)}`}>OK to share only</button>
          {can("website") && a.site && <button type="button" onClick={() => set({ site: undefined })} className={`${pill} ${on(1)}`}>{a.site === "on" ? "On website list" : "To review for website"} ×</button>}
          <span className="ml-auto flex items-center gap-3 text-[13px] text-[color:var(--t-muted)]"><span role="status">{data ? `${data.total} found` : "Loading…"}</span>
            {(can("write") || boot.share) && rows.length > 0 && <button type="button" className={btnSmall} onClick={() => { setPicking(!picking); setPicked(new Set()); setOpen(null); }}>{picking ? "Done" : "Select"}</button>}</span>
        </div>
        {picking && <Bulk ids={[...picked]} total={rows.length} onAll={() => setPicked(new Set(rows.map((r) => r.id)))} onDone={again} />}
        {err && <p role="alert" className={`${errorBox} mt-3`}>{err}</p>}
        <div className={busy && data ? "opacity-60 transition-opacity" : ""}>
          {groups(rows).map((g, i) => (
            <section key={`${g.key}${i}`} className="mt-5">
              <div className="mb-2.5 flex flex-wrap items-baseline gap-x-3"><h2 className="!m-0 break-words font-display !text-lg font-bold text-[color:var(--t-title)]">{g.title}</h2><span className="text-[13px] text-[color:var(--t-muted)]">{g.sub}</span></div>
              <div className={`grid grid-cols-2 gap-2.5 sm:grid-cols-3 ${open && !phone ? "xl:grid-cols-4" : "lg:grid-cols-4 xl:grid-cols-5"}`}>{g.rows.map((p) => <Tile key={p.id} p={p} marks src={p.thumb ? urls[p.thumb] : undefined} on={picking ? picked.has(p.id) : open === p.code} onClick={(e) => tap(p, e)} />)}</div>
            </section>
          ))}
        </div>
        {data && !rows.length && <div className={`${card} mt-4`}><Empty>{a.q || a.season || a.event || a.tag || a.what || a.share || a.site ? "Nothing matches. Try fewer words or filters." : logos ? "No logos yet. A Lead can set a Drive folder to feed Logos under Admin, Folders." : a.album ? "This album is empty. Open a photo and tap Add to album." : "No photos yet. They show up here once a Lead turns on the photo folder, or when someone uploads one."}</Empty></div>}
        {data && rows.length < data.total && <div className="py-4 text-center"><button type="button" className={btnGhost} onClick={async () => { const r = await load(rows.length).catch(() => null); if (r) setExtra({ key, rows: [...(extra.key === key ? extra.rows : []), ...r.rows] }); }}>Show more</button></div>}
      </div>
      {panel && (phone ? <Sheet title="Photo" onClose={() => setOpen(null)}>{panel}</Sheet> : <aside className="min-w-0"><div className={`${card} sticky top-4 max-h-[calc(100vh-2rem)] overflow-y-auto p-4`}>{panel}</div></aside>)}
    </div>
  );
}

function Detail({ code, onChange }: { code: string; onChange: () => Promise<void> }) {
  const { data, err, reload } = useLoad(`photo:${code}`, () => rpc<DocFull | null>("doc_get", { p_code: code }));
  if (err) return <p className={errorBox}>{err}</p>;
  return data ? <PhotoPanel d={data} onChange={async () => { await reload(); await onChange(); }} /> : <p className={muted}>Loading…</p>;
}

/** Label many photos at once. */
function Bulk({ ids, total, onAll, onDone }: { ids: string[]; total: number; onAll: () => void; onDone: () => Promise<void> }) {
  const { boot, can } = useDocs();
  const [what, setWhat] = useState<"tags" | "event" | "season" | "album" | "share" | "site" | null>(null), [tags, setTags] = useState<string[]>([]), [event, setEvent] = useState<EventRef | null>(null), [season, setSeason] = useState<number | null>(null);
  const { save, busy, mark } = useSave();
  const run = (fn: string, args: Record<string, unknown>) => save(async () => { for (let i = 0; i < ids.length; i += 200) await rpc(fn, { p_ids: ids.slice(i, i + 200), ...args }); setWhat(null); setTags([]); await onDone(); });
  const [note, setNote] = useState<string | null>(null);
  const site = (on: boolean) => save(async () => { setNote(null); for (let i = 0; i < ids.length; i += 200) { const r = await approve(ids.slice(i, i + 200), on, true); if (r.error) throw new Error(r.error); if (r.note) setNote(r.note); } setWhat(null); await onDone(); });
  const b = (k: NonNullable<typeof what>, t: string) => <button type="button" disabled={!ids.length} aria-pressed={what === k} className={`${btnSmall} ${what === k ? "border-[color:var(--p-accent)]!" : ""}`} onClick={() => setWhat(what === k ? null : k)}>{t}</button>;
  return (
    <div className={`${card} sticky top-2 z-10 mt-3 p-3`}>
      <div className="flex flex-wrap items-center gap-2 text-sm"><b>{ids.length} picked</b>{ids.length < total && <button type="button" className={btnSmall} onClick={onAll}>Pick all {total} shown</button>}
        {can("write") && <>{b("tags", "Add tags")}{b("event", "Set event")}{b("season", "Set season")}{b("album", "Add to album")}</>}{boot.share && b("share", "OK to share")}{can("website") && b("site", "Show on website")}{mark}</div>
      {what === "tags" && <div className="mt-2 flex flex-wrap items-center gap-2"><div className="min-w-0 flex-1"><WordsPick value={tags} onChange={setTags} placeholder="robot, pit" suggest={boot.tags} /></div><button type="button" disabled={busy || !tags.length} className={btnCta} onClick={() => run("doc_label", { p: { add_tags: tags } })}>Add to {ids.length}</button></div>}
      {what === "event" && <div className="mt-2 flex flex-wrap items-center gap-2"><div className="min-w-0 max-w-sm flex-1"><EventPick value={event} onChange={setEvent} /></div><button type="button" disabled={busy} className={btnCta} onClick={() => run("doc_label", { p: { event: event?.id ?? null } })}>Set on {ids.length}</button></div>}
      {what === "season" && <div className="mt-2 flex flex-wrap items-center gap-2"><div className="w-44"><SeasonPick value={season} onChange={setSeason} /></div><button type="button" disabled={busy} className={btnCta} onClick={() => run("doc_label", { p: { season } })}>Set on {ids.length}</button></div>}
      {what === "album" && <AlbumPick ids={ids} onDone={onDone} />}
      {what === "share" && <div className="mt-2 flex flex-wrap gap-2"><Sure yes={`Yes, all ${ids.length} are OK to share`} busy={busy} onNo={() => setWhat(null)} onYes={() => run("doc_share", { p_on: true })}>The team could use them outside, for example in a sponsor deck. Check that everyone shown has said yes to photos in their profile. <button type="button" className="font-semibold underline" onClick={() => run("doc_share", { p_on: false })}>Take the mark off instead</button></Sure></div>}
      {what === "site" && <div className="mt-2"><Sure yes="Yes, everyone has a release" busy={busy} onNo={() => setWhat(null)} onYes={() => site(true)}>Does everyone shown in all {ids.length} have a media release? Anyone will be able to see them. <button type="button" className="font-semibold underline" onClick={() => site(false)}>Take them off the website instead</button></Sure></div>}
      {note && <p role="status" className="!mb-0 mt-2 text-[13px]">{note}</p>}
    </div>
  );
}

function AlbumHead({ id }: { id: string }) {
  const router = useRouter();
  const { data, reload } = useLoad("albums", () => rpc<Album[]>("doc_albums_list"));
  const a = data?.find((x) => x.id === id);
  const [name, setName] = useState<string | null>(null), [sure, setSure] = useState(false);
  const { save, busy, mark } = useSave();
  if (!a) return null;
  return (
    <div className="mb-3">
      <div className="flex flex-wrap items-center gap-2">{name == null ? <h2 className="!m-0 font-display !text-xl font-bold text-[color:var(--t-title)]">{a.name}</h2> : <input autoFocus value={name} maxLength={80} aria-label="Album name" onChange={(e) => setName(e.target.value)} className={`${inputCls} !w-64`} />}
        {a.mine && (name == null ? <><button type="button" className={btnSmall} onClick={() => setName(a.name)}>Rename</button><button type="button" className={btnSmall} onClick={() => setSure(true)}>Delete album</button></> : <button type="button" disabled={busy} className={btnSmall} onClick={() => save(async () => { await rpc("doc_album_save", { p_id: id, p_name: name }); await reload(); setName(null); })}>Save</button>)}{mark}</div>
      {sure && <div className="mt-2 max-w-md"><Sure yes="Delete album" busy={busy} onNo={() => setSure(false)} onYes={() => save(async () => { await rpc("doc_album_delete", { p_id: id }); router.push(`${BASE}?view=albums`); })}>The photos stay in Media and in Drive. Only the album goes.</Sure></div>}
    </div>
  );
}

function Albums() {
  const { can } = useDocs();
  const { data, err, reload } = useLoad("albums", () => rpc<Album[]>("doc_albums_list"));
  const urls = useUrls((data ?? []).flatMap((a) => a.thumbs));
  const [name, setName] = useState("");
  const { save, busy, mark } = useSave();
  return (
    <div>
      {can("write") && <form className="mb-4 flex max-w-md flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) save(async () => { await rpc("doc_album_save", { p_id: null, p_name: name }); setName(""); await reload(); }); }}><input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="New album, such as Sponsor deck" aria-label="New album" className={`${inputCls} min-w-0 flex-1`} /><button disabled={busy || !name.trim()} className={btnCta}>Make album</button>{mark}</form>}
      {err && <p className={errorBox}>{err}</p>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">{data?.map((a) => (
        <Link key={a.id} href={`${BASE}?album=${a.id}`} className={`${card} block min-w-0 overflow-hidden no-underline hover:border-[color:var(--p-accent)]`}>
          <span className="grid aspect-[5/3] grid-cols-2 grid-rows-2 gap-0.5 bg-[color:var(--t-chip)]">{a.thumbs.map((t, i) => urls[t] && (
            // eslint-disable-next-line @next/next/no-img-element -- a private file with a link that changes every hour
            <img key={t} src={urls[t]} alt="" className={`size-full min-h-0 object-cover ${a.thumbs.length === 1 ? "col-span-2 row-span-2" : a.thumbs.length === 2 || (a.thumbs.length === 3 && i === 0) ? "row-span-2" : ""}`} />))}</span>
          <span className="block p-3"><b className="block break-words text-[color:var(--t-title)]">{a.name}</b><span className={`text-[12.5px] ${muted}`}>{a.n} {a.n === 1 ? "item" : "items"}{a.by && ` · ${a.by}`}</span></span></Link>))}</div>
      {data && !data.length && <div className={card}><Empty>No albums yet. An album is a hand-picked set, such as photos for a sponsor deck.</Empty></div>}
    </div>
  );
}

interface Job { name: string; pct: number; done?: boolean; error?: string }
function Upload({ onClose }: { onClose: (done: boolean) => void }) {
  const [event, setEvent] = useState<EventRef | null>(null), [tags, setTags] = useState<string[]>([]), [jobs, setJobs] = useState<Job[]>([]);
  const { boot } = useDocs();
  const busy = jobs.some((j) => !j.done && !j.error), any = jobs.some((j) => j.done);
  const add = async (list: File[]) => {
    const base = jobs.length, set = (i: number, p: Partial<Job>) => setJobs((o) => o.map((j, k) => (k === base + i ? { ...j, ...p } : j)));
    setJobs((o) => [...o, ...list.map((f) => ({ name: f.name, pct: 0 }))]);
    for (const [i, f] of list.entries()) {
      try {
        const mime = f.type || "application/octet-stream", r = event ? await startMediaUpload(event.id, f.name, mime, f.size) : await startMedia(f.name, mime, f.size);
        if (r.error || !r.url) throw new Error(r.error ?? "Couldn't start the upload.");
        const id = await putFile(r.url, f, (pct) => set(i, { pct }));
        if (event) { const x = await finishMediaUpload(event.id, id); if (x.error) throw new Error(x.error); }
        const x = await finishMedia(id);
        if (x.error) throw new Error(x.error);
        if (x.id && tags.length) await rpc("doc_label", { p_ids: [x.id], p: { add_tags: tags } }).catch((e) => { throw new Error(`It uploaded, but its tags didn't save: ${errMsg(e)}`); });
        set(i, { pct: 100, done: true });
      } catch (e) { set(i, { error: errMsg(e) }); }
    }
  };
  return (
    <Sheet title="Add photos or video" onClose={() => { if (!busy) onClose(any); }}>
      <div className="space-y-4">
        <div><label htmlFor="up-e" className={`${lbl} mb-1 block`}>From an event?</label><EventPick id="up-e" value={event} onChange={setEvent} any="No event" /><p className={`!mb-0 mt-1 text-xs ${muted}`}>Event photos go in the event&apos;s own folder, and only people on its crew list can add them.</p></div>
        <div><label htmlFor="up-t" className={`${lbl} mb-1 block`}>Tags</label><WordsPick id="up-t" value={tags} onChange={setTags} placeholder="robot, pit" suggest={boot.tags} /></div>
        <label className={`${btnCta} w-full cursor-pointer py-3! ${busy ? "pointer-events-none opacity-60" : ""}`}>{busy ? "Uploading…" : "Pick photos or videos"}<input type="file" accept="image/*,video/*" multiple disabled={busy} className="sr-only" onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ""; if (l.length) add(l); }} /></label>
        <ul className="!m-0 !list-none space-y-2 !p-0 text-sm">{jobs.map((j, i) => <li key={i}><span className="flex justify-between gap-3"><span className="min-w-0 truncate">{j.name}</span><span className={j.error ? "text-[color:var(--p-error-text)]" : muted}>{j.error ? "Failed" : j.done ? "✓" : `${j.pct}%`}</span></span>{j.error && <span className="text-xs text-[color:var(--p-error-text)]">{j.error}</span>}</li>)}</ul>
        {any && !busy && <button type="button" className={btnGhost} onClick={() => onClose(true)}>Done</button>}
      </div>
    </Sheet>
  );
}
