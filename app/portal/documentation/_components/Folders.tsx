"use client";
// Which Drive folders show here, who sees each one, and where their new files go.
import { useState, type ReactNode } from "react";
import { FolderPicker } from "@/app/portal/events/_components/FolderPicker";
import { AUDIENCES, FEEDS, TYPES, label, type Audience } from "@/lib/docs";
import { errMsg, rpc } from "@/lib/inventory-client";
import { Badge, Empty, PeoplePick, SeasonPick, Sure } from "./bits";
import { Page, useDocs, useLoad, useSave } from "./shell";
import { btnCta, btnGhost, btnSmall, card, errorBox, inputCls, lbl, linkBtn, muted, okText } from "./ui";

export interface Folder { id: string; drive_id: string; shared_drive: string | null; name: string; path: string; is_on: boolean; audience: Audience; people: string[]; feeds: keyof typeof FEEDS; topic_id: string | null; type: string | null; season: number | null; season_from_name: boolean; pin: boolean; no_website: boolean; files: number; hidden: number; reading: boolean }
export interface AdminData {
  folders: Folder[]; drive: { connected: boolean; error: string | null } | null; todo: { folders: number; text: number; thumbs: number; copies: number }; bytes: number;
  settings: { copies_on: boolean; copies_dir: string | null; copies_path: string | null; private_dir: string | null; private_path: string | null; check_months: number; synced_at: string | null; sync_error: string | null };
  deleted: { id: string; title: string; kind: string; at: string; by: string | null }[];
}
export const useAdmin = () => useLoad("doc-admin", () => rpc<AdminData>("doc_admin"));
const SRC = "/api/documentation/folders";
const COLS = "lg:grid-cols-[56px_minmax(0,1.2fr)_minmax(0,1.3fr)_minmax(0,1.2fr)_64px]";
const FREE = 500 * 1024 * 1024;

const since = (iso: string) => { const m = Math.round((Date.now() - Date.parse(iso)) / 60_000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} hr ago` : new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }); };
/** The path starts with the drive's name. */
const driveOf = (f: Folder) => f.path.split(" / ")[0]!;
const audienceText = (f: Folder) => (f.audience === "people" ? `${f.people.length} ${f.people.length === 1 ? "person" : "people"}` : AUDIENCES[f.audience]) + (f.audience !== "everyone" && f.audience !== "people" && f.people.length ? ` + ${f.people.length} ${f.people.length === 1 ? "person" : "people"}` : "");

export function Folders() {
  return <Page title={undefined} need="folders"><Inner /></Page>;
}

function Inner() {
  const { topicPath, reload: reboot } = useDocs();
  const { data, err, reload } = useAdmin();
  const [open, setOpen] = useState<{ id: string; what: "who" | "where" } | null>(null), [ask, setAsk] = useState<Folder | null>(null), [adding, setAdding] = useState(false);
  const look = useSave(), { save, busy, mark } = useSave();
  const again = async () => { await reload(); await reboot(); };
  const lookNow = () => look.save(async () => {
    for (let i = 0; i < 40; i++) {
      const r = await fetch("/api/documentation/sync", { method: "POST" }), j = (await r.json().catch(() => ({}))) as { error?: string; skipped?: string; more?: boolean };
      if (!r.ok || j.error) throw new Error(j.error ?? "Couldn't check Google Drive.");
      if (j.skipped) throw new Error(j.skipped === "already running" ? "A check is already running. Try again in a minute." : `Nothing checked: ${j.skipped}.`);
      const d = await rpc<AdminData>("doc_admin");
      await reload();
      if (!j.more && !d.todo.folders && !d.todo.text && !d.todo.thumbs) break;
    }
    await reboot();
  }, "✓ Up to date");
  const put = (f: Folder, p: Partial<Folder>) => save(async () => { await rpc("doc_folder_save", { p: { id: f.id, ...p } }); await again(); });
  if (!data) return err ? <p role="alert" className={errorBox}>{err}</p> : <p className={muted}>Loading…</p>;
  const drives = [...new Set(data.folders.map(driveOf))].sort(), t = data.todo;
  const pill = "portal-surface max-w-full rounded-xl border border-[color:var(--t-band-line)] bg-[color:var(--p-surface)] px-3 py-1.5 text-left text-[13px] font-semibold text-[color:var(--p-accent)]";
  const goes = (f: Folder) => (f.feeds === "media" ? "Media" : f.feeds === "logos" ? "Logos" : [f.pin && "Pinned on Home", f.topic_id && topicPath(f.topic_id), f.season_from_name && "Season from subfolder"].filter(Boolean).join(", ") || "Inbox");
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="min-w-0"><h1 className="!m-0 font-display !text-[26px] font-extrabold leading-tight text-[color:var(--t-title)] md:!text-[32px]">Drive folders</h1><div className={`text-[13.5px] ${muted}`}>Only folders that are on show up in Documentation. Files stay where they are in Drive.</div></div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px]">
          {look.mark ?? <>{data.drive?.connected ? <span className={`font-semibold ${okText}`}>✓ Connected</span> : <span className="font-semibold text-[color:var(--p-error-text)]">Google Drive isn&apos;t connected</span>}{data.settings.synced_at && <span className={muted}>Last looked {since(data.settings.synced_at)}</span>}</>}
          <button type="button" className={data.folders.length ? btnGhost : btnCta} onClick={() => setAdding(!adding)}>+ Add folders</button>
          {data.folders.length > 0 && <button type="button" disabled={look.busy || !data.drive?.connected} className={btnCta} onClick={lookNow}>{look.busy ? "Looking…" : "Look now"}</button>}
        </div>
      </div>
      {!data.drive?.connected && <p className={`${errorBox} mb-4`}>Connect the team Google Drive under Team Events, Admin, Settings. Documentation uses the same connection.</p>}
      {(data.settings.sync_error || data.drive?.error) && <p role="alert" className={`${errorBox} mb-4`}>The last check had trouble: {data.settings.sync_error ?? data.drive?.error}</p>}
      {adding && <AddFolder have={data.folders} onDone={async () => { setAdding(false); await again(); }} onCancel={() => setAdding(false)} />}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,340px)]">
        <div className={`${card} min-w-0 overflow-hidden`}>
          <div className={`${lbl} hidden gap-4 border-b border-[color:var(--t-line)] px-4 py-3 lg:grid ${COLS}`}><span>On</span><span>Folder</span><span>Who sees it</span><span>New files go to</span><span>Files</span></div>
          {drives.map((d) => (
            <section key={d} aria-label={d}>
              <h2 className={`${lbl} !m-0 !font-sans border-b border-[color:var(--t-row-line)] bg-[color:var(--t-note)] px-4 py-2.5`}>{d === "My Drive" ? d : `Shared drive: ${d}`}</h2>
              {data.folders.filter((f) => driveOf(f) === d).map((f) => (
                <div key={f.id} className="border-b border-[color:var(--t-row-line)] last:border-b-0">
                  <div className={`grid grid-cols-[56px_minmax(0,1fr)] items-center gap-x-4 gap-y-2 px-4 py-2.5 ${COLS}`}>
                    <button type="button" role="switch" aria-checked={f.is_on} aria-label={`Show ${f.name}`} disabled={busy} onClick={() => (f.is_on ? put(f, { is_on: false }) : setAsk(f))} className={`portal-surface relative h-[22px] w-[38px] rounded-full transition-colors ${f.is_on ? "bg-[#15803d]!" : "bg-[color:var(--p-border-strong)]!"}`}><span className={`absolute top-[2px] size-[18px] rounded-full bg-white transition-[left] ${f.is_on ? "left-[18px]" : "left-[2px]"}`} /></button>
                    <button type="button" onClick={() => setAsk(ask?.id === f.id ? null : f)} className={`min-w-0 break-words text-left text-[14.5px] font-semibold ${f.is_on ? "" : muted}`}>{f.path === driveOf(f) ? "Whole drive" : f.path.slice(driveOf(f).length + 3)}{f.reading && <span className={`block text-xs font-normal ${muted}`}>Still reading…</span>}</button>
                    {f.is_on ? <><span className="max-lg:col-start-2"><button type="button" aria-expanded={open?.id === f.id && open.what === "who"} className={pill} onClick={() => setOpen(open?.id === f.id && open.what === "who" ? null : { id: f.id, what: "who" })}><span className="lg:hidden">Seen by: </span>{audienceText(f)} ▾</button></span>
                      <span className="max-lg:col-start-2"><button type="button" aria-expanded={open?.id === f.id && open.what === "where"} className={pill} onClick={() => setOpen(open?.id === f.id && open.what === "where" ? null : { id: f.id, what: "where" })}><span className="lg:hidden">New files: </span>{goes(f)} ▾</button></span>
                      <span className="font-mono text-[13px] max-lg:col-start-2">{f.files.toLocaleString("en-US")}<span className="lg:hidden"> {f.files === 1 ? "file" : "files"}</span></span></>
                      : <><span className={`text-[13.5px] max-lg:col-start-2 ${muted}`}>Not shown</span><span className={`max-lg:hidden ${muted}`}>–</span><span className="max-lg:hidden" /></>}
                  </div>
                  {open?.id === f.id && <div className="border-t border-[color:var(--t-row-line)] bg-[color:var(--t-note)] px-4 py-4"><Rule key={open.what} f={f} what={open.what} onDone={async () => { setOpen(null); await again(); }} onCancel={() => setOpen(null)} /></div>}
                </div>
              ))}
            </section>
          ))}
          {!data.folders.length && <Empty>No folders yet. Start with “+ Add folders” and pick a Shared drive. After that, Look now reads what’s in them.</Empty>}
        </div>
        <aside className="min-w-0 space-y-4 max-xl:order-first">
          {mark}
          {ask && <Look key={ask.id} f={data.folders.find((x) => x.id === ask.id) ?? ask} onClose={() => setAsk(null)} onDone={again} />}
          {t.folders + t.text + t.thumbs + t.copies > 0 && <div className={`${card} p-4 text-[13.5px]`}><div className={`${lbl} mb-2`}>Still to do</div>{([["folders to read", t.folders], ["files to read for search", t.text], ["photo previews", t.thumbs], ["page copies", t.copies]] as [string, number][]).filter(([, n]) => n).map(([k, n]) => <div key={k}>{n.toLocaleString("en-US")} {k}</div>)}<p className={`!mb-0 mt-2 ${muted}`}>The portal works through these in the background. Look now goes faster.</p></div>}
          <div className={`${card} p-4 text-[13.5px] max-xl:hidden`}><div className={`${lbl} mb-2`}>Space used by search</div><div className="h-2 overflow-hidden rounded-full bg-[color:var(--t-chip)]"><div className="h-full rounded-full bg-[#15803d]" style={{ width: `${Math.min(100, Math.max(2, (data.bytes / FREE) * 100))}%` }} /></div><div className="mt-2">{Math.max(1, Math.round(data.bytes / 1024 / 1024))} MB of the free 500 MB</div></div>
        </aside>
      </div>
    </>
  );
}

interface FileRow { id: string; title: string; name: string | null; mime: string | null; kind: string; path: string | null; hidden: boolean; url: string | null }
/** What's inside, before (or after) it's turned on. */
function Look({ f, onClose, onDone }: { f: Folder; onClose: () => void; onDone: () => Promise<void> }) {
  const [who, setWho] = useState(false), [all, setAll] = useState(false), [sure, setSure] = useState(false);
  const { data, err, reload } = useLoad(`files:${f.id}:${f.files}`, () => rpc<FileRow[]>("doc_folder_files", { p_id: f.id }));
  const { save, busy, mark } = useSave();
  const shown = all ? data : data?.slice(0, 3);
  return (
    <div className={`${card} border-2! border-[color:var(--p-accent)]! p-4`}>
      <div className="flex items-start justify-between gap-2"><h2 className="!m-0 min-w-0 break-words font-display !text-xl font-bold text-[color:var(--t-title)]">{f.is_on ? f.name : `Turn on ${f.name}?`}</h2><button type="button" aria-label="Close" onClick={onClose} className="px-1 text-lg leading-none">×</button></div>
      {f.reading && !f.files ? <p className={`!mb-0 mt-2 text-sm ${muted}`}>The portal hasn&apos;t read this folder yet. Tap Look now to see what&apos;s in it.</p>
        : <p className="!mb-0 mt-2 text-sm">{f.files.toLocaleString("en-US")} files {f.is_on ? "show" : "would show"} to <b>{f.audience === "everyone" ? "everyone" : audienceText(f)}</b>{f.audience === "everyone" ? " with the app, students included." : "."}{f.hidden > 0 && ` ${f.hidden} are hidden.`}</p>}
      {err && <p className={errorBox}>{err}</p>}
      {!!data?.length && <ul className="!my-3 max-h-80 !list-none space-y-2 overflow-y-auto border-y border-[color:var(--t-line)] !px-0 py-3 text-sm">{shown?.map((x) => <li key={x.id} className="flex items-center gap-2"><Badge d={x} /><span className="min-w-0 flex-1 break-words">{x.title}</span>{x.hidden && <button type="button" disabled={busy} className={btnSmall} onClick={() => save(async () => { await rpc("doc_hide", { p_ids: [x.id], p_on: false }); await reload(); await onDone(); })}>Show again</button>}</li>)}
        {!all && data.length > 3 && <li><button type="button" className={linkBtn} onClick={() => setAll(true)}>See {data.length < f.files ? `the first ${data.length}` : `all ${data.length}`}</button></li>}</ul>}
      {who ? <div className="mt-3"><Rule f={f} what="who" onDone={async () => { setWho(false); await onDone(); }} onCancel={() => setWho(false)} /></div>
        : sure ? <div className="mt-3"><Sure yes="Take it off the list" busy={busy} onNo={() => setSure(false)} onYes={() => save(async () => { await rpc("doc_folder_remove", { p_id: f.id }); onClose(); await onDone(); })}>Its files leave Documentation. Nothing changes in Google Drive. Turning it off instead keeps its settings.</Sure></div>
        : <div className="mt-3 flex flex-wrap gap-2">{!f.is_on && <button type="button" disabled={busy} className={btnCta} onClick={() => save(async () => { await rpc("doc_folder_save", { p: { id: f.id, is_on: true } }); await onDone(); })}>Turn on</button>}<button type="button" className={btnGhost} onClick={() => setWho(true)}>Change who sees it</button><button type="button" className={btnSmall} onClick={() => setSure(true)}>Take off the list</button></div>}
      {mark && <div className="mt-2">{mark}</div>}
    </div>
  );
}

function Rule({ f, what, onDone, onCancel }: { f: Folder; what: "who" | "where"; onDone: () => Promise<void>; onCancel: () => void }) {
  const { boot, topicPath } = useDocs();
  const [v, setV] = useState(f);
  const { save, busy, mark } = useSave();
  const set = (p: Partial<Folder>) => setV((o) => ({ ...o, ...p }));
  const tick = (k: "season_from_name" | "pin" | "no_website", text: ReactNode) => <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={v[k]} onChange={(e) => set({ [k]: e.target.checked })} className="mt-0.5 size-4 accent-[color:var(--p-cta-bg)]" />{text}</label>;
  return (
    <form className="max-w-xl space-y-3" onSubmit={(e) => { e.preventDefault(); save(async () => {
      await rpc("doc_folder_save", { p: what === "who" ? { id: f.id, audience: v.audience, people: v.audience === "everyone" ? [] : v.people, no_website: v.no_website } : { id: f.id, feeds: v.feeds, topic_id: v.topic_id, type: v.type, season: v.season, season_from_name: v.season_from_name, pin: v.pin } });
      await onDone();
    }); }}>
      {what === "who" ? <>
        <label className="block"><span className={`${lbl} mb-1 block`}>Who sees it</span><select value={v.audience} onChange={(e) => set({ audience: e.target.value as Audience })} className={inputCls}>{Object.entries(AUDIENCES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        {v.audience !== "everyone" && <div><span className={`${lbl} mb-1 block`}>{v.audience === "people" ? "People" : "And these people"}</span><PeoplePick value={v.people} onChange={(people) => set({ people })} /></div>}
        {tick("no_website", "Never offer these files for the public website")}
        <p className={`!m-0 text-[13px] ${muted}`}>This is about what the portal shows. Anyone who&apos;s a member of the Shared drive can still open it in Google Drive.</p>
      </> : <>
        <label className="block"><span className={`${lbl} mb-1 block`}>They show up in</span><select value={v.feeds} onChange={(e) => set({ feeds: e.target.value as Folder["feeds"] })} className={inputCls}>{Object.entries(FEEDS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        {v.feeds === "docs" && <><label className="block"><span className={`${lbl} mb-1 block`}>Topic</span><select value={v.topic_id ?? ""} onChange={(e) => set({ topic_id: e.target.value || null })} className={inputCls}><option value="">None, so they wait in the Inbox</option>{boot.topics.map((t) => <option key={t.id} value={t.id}>{topicPath(t.id)}</option>)}</select></label>
          <label className="block"><span className={`${lbl} mb-1 block`}>Type</span><select value={v.type ?? ""} onChange={(e) => set({ type: e.target.value || null })} className={inputCls}><option value="">Not set</option>{Object.entries(TYPES).map(([k]) => <option key={k} value={k}>{label(TYPES, k)}</option>)}</select></label>
          {tick("pin", "Pin its files on Home")}</>}
        {tick("season_from_name", <>Read the season from folder and file names, such as “2026 Season”</>)}
        <div><span className={`${lbl} mb-1 block`}>{v.season_from_name ? "Season when no name has one" : "Season"}</span><SeasonPick value={v.season} onChange={(season) => set({ season })} /></div>
        <p className={`!m-0 text-[13px] ${muted}`}>Files somebody already labeled keep their labels.</p>
      </>}
      <div className="flex flex-wrap items-center gap-2"><button disabled={busy} className={btnCta}>{busy ? "Saving…" : "Save"}</button><button type="button" className={btnGhost} onClick={onCancel}>Cancel</button>{mark}</div>
    </form>
  );
}

function AddFolder({ have, onDone, onCancel }: { have: Folder[]; onDone: () => Promise<void>; onCancel: () => void }) {
  const [drive, setDrive] = useState<{ id: string; name: string } | null>(null);
  const { save, busy, mark } = useSave();
  const add = (id: string, path: string, driveId: string) => rpc("doc_folder_save", { p: { drive_id: id, shared_drive: driveId === "root" ? null : driveId, name: path.split(" / ").pop(), path, is_on: false, ...(/photo|video|media/i.test(path.split(" / ").pop()!) ? { feeds: "media" } : {}), ...(/leadership/i.test(path) ? { audience: "leads", no_website: true } : /business|finance/i.test(path) ? { audience: "staff", no_website: true } : {}) } });
  return (
    <div className="mb-5 max-w-2xl space-y-3">
      {!drive ? <FolderPicker src={SRC} onCancel={onCancel} onPick={(id, path, driveId) => { if (path.includes(" / ")) save(async () => { await add(id, path, driveId); await onDone(); }); else setDrive({ id, name: path }); }} /> : (
        <div className={`${card} space-y-3 p-4`}><b>{drive.name}</b><p className={`!m-0 text-sm ${muted}`}>List each folder in it, so each one can have its own rule, or treat the whole drive as one. Nothing shows until you turn it on.</p>
          <div className="flex flex-wrap gap-2"><button type="button" disabled={busy} className={btnCta} onClick={() => save(async () => {
            const r = await fetch(`${SRC}?parent=${encodeURIComponent(drive.id)}`), j = (await r.json()) as { folders?: { id: string; name: string }[]; error?: string };
            if (!r.ok) throw new Error(j.error ?? "Couldn't read Google Drive.");
            const fresh = (j.folders ?? []).filter((f) => !have.some((h) => h.drive_id === f.id));
            if (!fresh.length) throw new Error("There are no other folders in it to add.");
            const bad: string[] = [];
            for (const f of fresh) await add(f.id, `${drive.name} / ${f.name}`, drive.id).catch((e) => bad.push(`${f.name}: ${errMsg(e)}`));
            await onDone();
            if (bad.length) throw new Error(bad.join(" "));
          })}>{busy ? "Adding…" : "List each folder"}</button>{drive.id !== "root" && <button type="button" disabled={busy} className={btnGhost} onClick={() => save(async () => { await add(drive.id, drive.name, drive.id); await onDone(); })}>The whole drive as one</button>}<button type="button" className={btnGhost} onClick={() => setDrive(null)}>Back</button></div></div>
      )}
      {mark}
    </div>
  );
}
