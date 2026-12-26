"use client";
// One photo or video: what it is, its labels, albums, and who may use it.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { docHref, driveFrames, seasonLabel, type Album, type DocFull } from "@/lib/docs";
import { rpc } from "@/lib/inventory-client";
import { getAccess } from "../actions";
import { EventPick, SeasonPick, Sure, WordsPick, dot, useUrls } from "./bits";
import { Site } from "./DocPage";
import { useDocs, useLoad, useSave } from "./shell";
import { btnCta, btnGhost, btnSmall, chip, inputCls, lbl, linkBtn, muted, okText } from "./ui";

/** Remembered for the next page someone writes: "Use in a page". */
export const USE_KEY = "doc-use-photo";

export function PhotoPanel({ d, big, onChange }: { d: DocFull; big?: boolean; onChange: () => Promise<void> }) {
  const { can, boot } = useDocs();
  const router = useRouter();
  const [edit, setEdit] = useState(false), [title, setTitle] = useState(d.title), [tags, setTags] = useState(d.tags), [event, setEvent] = useState(d.event), [season, setSeason] = useState(d.season);
  const [albums, setAlbums] = useState(false), [play, setPlay] = useState(false), [failed, setFailed] = useState(false), [sure, setSure] = useState(false);
  const { save, busy, mark } = useSave();
  const urls = useUrls([d.thumb]);
  const video = d.mime?.startsWith("video/"), f = driveFrames(d.drive!, d.mime), src = failed ? (d.thumb ? urls[d.thumb] : null) : `/api/documentation/media/${d.id}`;
  const rows: [string, ReactNode][] = [
    ["Event", d.event && <Link href={`/portal/events/${d.event.id}`} className="font-semibold">{d.event.title}</Link>], ["Taken", d.taken && new Date(d.taken).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })],
    ["Added by", d.created_by ?? d.by], ["Season", seasonLabel(d.season)], ["Folder", d.folder], ["Tags", d.tags.length > 0 && <span className="flex flex-wrap gap-1">{d.tags.map((t) => <Link key={t} href={`/portal/documentation/media?tag=${encodeURIComponent(t)}`} className={chip}>{t}</Link>)}</span>],
    ["Album", d.albums.map((a) => a.name).join(", ")], ["Size", d.width && d.height ? `${d.width} × ${d.height}` : null], ["Copies", d.also > 0 && `${d.also} more of the same file in Drive`],
    ["Sharing", <span key="s" className={d.share ? `font-semibold ${okText}` : muted}>{d.share ? `✓ OK to share outside the team${d.share_by ? `, by ${d.share_by}` : ""}` : "Team only"}</span>],
  ];
  const share = (on: boolean) => save(async () => { await rpc("doc_share", { p_ids: [d.id], p_on: on }); setSure(false); await onChange(); });
  return (
    <div className={big ? "grid grid-cols-1 gap-4" : ""}>
      <div className="overflow-hidden rounded-[10px] bg-[color:var(--t-chip)]">
        {video && play ? <iframe src={f.view} title={d.title} allow="autoplay; fullscreen" className="aspect-video w-full border-0" />
          : <button type="button" disabled={!video} aria-label={video ? `Play ${d.title}` : undefined} onClick={() => setPlay(true)} className="relative block w-full">
              {/* eslint-disable-next-line @next/next/no-img-element -- served by our own route, sized already */}
              {src ? <img src={src} alt={d.title} onError={() => setFailed(true)} className={`mx-auto block w-full object-contain ${big ? "max-h-[70vh]" : "max-h-64"}`} /> : <span className={`grid h-40 place-items-center text-sm ${muted}`}>No preview yet</span>}
              {video && <span aria-hidden className="absolute inset-0 m-auto grid size-14 place-items-center rounded-full bg-black/65 pl-1 text-xl text-white">▶</span>}</button>}
      </div>
      <div>
        <h2 className="!mb-0 !mt-3 break-words font-display !text-xl font-bold text-[color:var(--t-title)]">{d.title}</h2>
        <p className={`!mb-3 break-all text-[13px] ${muted}`}>{dot(d.name)}</p>
        {!edit ? <dl className="grid grid-cols-[76px_minmax(0,1fr)] gap-x-2 gap-y-2 text-[13.5px]">{rows.filter(([, v]) => v).map(([k, v]) => <div key={k} className="contents"><dt className={muted}>{k}</dt><dd className="m-0 min-w-0 break-words">{v}</dd></div>)}</dl> : (
          <div className="space-y-3">
            <div><label htmlFor="ph-t" className={`${lbl} mb-1 block`}>Title</label><input id="ph-t" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} className={inputCls} /></div>
            <div><label htmlFor="ph-g" className={`${lbl} mb-1 block`}>Tags</label><WordsPick id="ph-g" value={tags} onChange={setTags} placeholder="robot, pit" suggest={boot.tags} /></div>
            <div><label htmlFor="ph-e" className={`${lbl} mb-1 block`}>Event</label><EventPick id="ph-e" value={event} onChange={setEvent} /></div>
            <div><label htmlFor="ph-s" className={`${lbl} mb-1 block`}>Season</label><SeasonPick id="ph-s" value={season} onChange={setSeason} /></div>
            <div className="flex gap-2"><button type="button" disabled={busy} className={btnCta} onClick={() => save(async () => { await rpc("doc_label", { p_ids: [d.id], p: { tags, event: event?.id ?? null, season, ...(title !== d.title ? { title } : {}) } }); setEdit(false); await onChange(); })}>Save</button><button type="button" className={btnGhost} onClick={() => setEdit(false)}>Cancel</button></div>
          </div>
        )}
        <div className="mt-4 grid grid-cols-2 gap-2">
          {can("write") && !video && <button type="button" className={`${btnCta} col-span-2 py-2.5!`} onClick={() => { sessionStorage.setItem(USE_KEY, JSON.stringify({ id: d.id, title: d.title === d.name?.replace(/\.\w+$/, "") ? "" : d.title })); router.push("/portal/documentation/new"); }}>Use in a page</button>}
          {can("write") && <button type="button" className={btnGhost} aria-expanded={albums} onClick={() => setAlbums(!albums)}>Add to album</button>}
          {d.can.edit && !edit && <button type="button" className={btnGhost} onClick={() => setEdit(true)}>Edit labels</button>}
          <a href={`https://drive.google.com/uc?export=download&id=${encodeURIComponent(d.drive!)}`} target="_blank" rel="noopener noreferrer" className={btnGhost}>Download</a>
          <a href={f.open} target="_blank" rel="noopener noreferrer" className={btnGhost}>Open in Drive</a>
        </div>
        {albums && <AlbumPick ids={[d.id]} have={d.albums.map((a) => a.id)} onDone={onChange} />}
        <p className={`!mb-0 mt-2 text-[13px] ${muted}`}>Drive says no? <button type="button" className={linkBtn} disabled={busy} onClick={() => save(() => getAccess(d.id), "✓ You can open it now.")}>Get access</button></p>
        {d.can.share && <div className="mt-3">{sure ? <Sure yes="Yes, OK to share" busy={busy} onNo={() => setSure(false)} onYes={() => share(true)}>The team could use it outside, for example in a sponsor deck. Check that everyone shown has said yes to photos in their profile. This doesn&apos;t put it on the website.</Sure>
          : <button type="button" disabled={busy} className={btnSmall} onClick={() => (d.share ? share(false) : setSure(true))}>{d.share ? "Not OK to share after all" : "Mark OK to share"}</button>}</div>}
        {mark && <div className="mt-2">{mark}</div>}
        {d.can.site && <div className="mt-3"><Site d={d} again={onChange} /></div>}
        {!big && <p className="!mb-0 mt-3 text-[13px]"><Link href={docHref(d.code)}>Open on its own page</Link></p>}
      </div>
    </div>
  );
}

export function AlbumPick({ ids, have = [], onDone }: { ids: string[]; have?: string[]; onDone: () => Promise<void> | void }) {
  const { data, reload } = useLoad("albums", () => rpc<Album[]>("doc_albums_list"));
  const [name, setName] = useState("");
  const { save, busy, mark } = useSave();
  const put = (a: string, on = true) => save(async () => { await rpc("doc_album_put", { p_id: a, p_items: ids, p_on: on }); await onDone(); await reload(); }, on ? "✓ Added" : "✓ Taken out");
  return (
    <div className="mt-2 rounded-xl border border-[color:var(--t-line)] p-3">
      <div className="flex flex-wrap gap-1.5">{data?.filter((a) => !have.includes(a.id) || a.mine).map((a) => <button key={a.id} type="button" disabled={busy} aria-pressed={have.includes(a.id)} className={btnSmall} onClick={() => put(a.id, !have.includes(a.id))}>{have.includes(a.id) ? "✓ " : "+ "}{a.name}</button>)}</div>
      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) save(async () => { const id = await rpc<string>("doc_album_save", { p_id: null, p_name: name }); setName(""); await rpc("doc_album_put", { p_id: id, p_items: ids, p_on: true }); await onDone(); await reload(); }, "✓ Added"); }}>
        <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="New album" aria-label="New album" className={`${inputCls} min-w-0 flex-1 !py-1.5 text-sm`} /><button disabled={busy || !name.trim()} className={btnSmall}>Make</button></form>
      {mark && <div className="mt-1.5">{mark}</div>}
    </div>
  );
}
