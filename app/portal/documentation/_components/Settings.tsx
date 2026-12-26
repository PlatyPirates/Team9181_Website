"use client";
import { useState } from "react";
import { FolderPicker } from "@/app/portal/events/_components/FolderPicker";
import AllSettingsLink from "@/components/portal/AllSettingsLink";
import { rpc } from "@/lib/inventory-client";
import { setCopiesFolder } from "../actions";
import { Badge, Empty, dot } from "./bits";
import { useAdmin, type AdminData } from "./Folders";
import { Page, useDocs, useSave } from "./shell";
import { btnCta, btnGhost, btnSmall, card, errorBox, inputCls, lbl, muted, okText, sectionTitle } from "./ui";

export function Settings() {
  return <Page title="Settings" need="folders" actions={<AllSettingsLink app="documentation" />}><SettingsSections /></Page>;
}

/** The settings alone, also shown in the Settings app. */
export function SettingsSections() {
  const { data, err, reload } = useAdmin();
  if (!data) return err ? <p role="alert" className={errorBox}>{err}</p> : <p className={muted}>Loading…</p>;
  return <div className="max-w-3xl space-y-5"><Copies d={data} reload={reload} /><Months d={data} /><Deleted d={data} reload={reload} /></div>;
}

function Copies({ d, reload }: { d: AdminData; reload: () => Promise<void> }) {
  const s = d.settings;
  const [pick, setPick] = useState<"everyone" | "some" | null>(null);
  const { save, busy, mark } = useSave();
  const row = (which: "everyone" | "some", name: string, path: string | null, dir: string | null) => (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-[color:var(--t-row-line)] py-3"><span className="min-w-0 flex-[1_1_14rem]"><b className="block text-sm">{name}</b><span className={`break-words text-[13px] ${muted}`}>{path ?? "Not picked yet"}</span></span>
      {dir && <a href={`https://drive.google.com/drive/folders/${encodeURIComponent(dir)}`} target="_blank" rel="noopener noreferrer" className={btnSmall}>Open in Drive</a>}<button type="button" className={btnGhost} onClick={() => setPick(pick === which ? null : which)}>{dir ? "Change" : "Pick a folder"}</button></div>
  );
  return (
    <section className={`${card} p-4 sm:p-5`}>
      <h2 className={`${sectionTitle} !mt-0`}>Pages in Google Drive</h2>
      <p className={`!mb-3 mt-1 text-sm ${muted}`}>Photos and videos added to a page are kept in Drive, not in the portal. Every page is also saved there as a Markdown file beside them, plus a spreadsheet listing everything in Documentation. Copies go one way: editing one in Drive doesn&apos;t change the page. This is about members of the portal. Nothing here is public.</p>
      {row("everyone", "Pages the whole team can see", s.copies_path, s.copies_dir)}
      {row("some", "Pages limited to some members", s.private_path, s.private_dir)}
      <p className={`!mb-3 text-[13px] ${muted}`}>Pick a place for each, and the portal makes a “Portal copies” folder there. Put the second one in a drive only Leads can open. Until you pick a folder, those pages aren&apos;t copied, and their photos and videos stay in the connected Google account&apos;s own My Drive, in “Portal page photos and videos”. They move by themselves once you pick.</p>
      {pick && <FolderPicker key={pick} src="/api/documentation/folders" onCancel={() => setPick(null)} onPick={(id, path) => save(async () => { const r = await setCopiesFolder(pick, id, path); if (!r.error) { setPick(null); await reload(); } return r; })} />}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {s.copies_dir && <><span className={`text-sm font-semibold ${s.copies_on ? okText : muted}`}>{s.copies_on ? "✓ Copies are on" : "Copies are off"}</span>{s.copies_on && d.todo.copies > 0 && <span className={`text-sm ${muted}`}>{d.todo.copies} waiting</span>}<button type="button" disabled={busy} className={btnSmall} onClick={() => save(async () => { await rpc("doc_settings_save", { p: { copies_on: !s.copies_on } }); await reload(); })}>{s.copies_on ? "Turn off" : "Turn on"}</button></>}{busy ? <span className={`text-sm ${muted}`}>Saving…</span> : mark}</div>
    </section>
  );
}

function Months({ d }: { d: AdminData }) {
  const [n, setN] = useState(String(d.settings.check_months));
  const { save, busy, mark } = useSave();
  return (
    <form className={`${card} p-4 sm:p-5`} onSubmit={(e) => { e.preventDefault(); save(() => rpc("doc_settings_save", { p: { check_months: Number(n) } })); }}>
      <h2 className={`${sectionTitle} !mt-0`}>Checking docs</h2>
      <label htmlFor="months" className={`${lbl} mb-1 mt-2 block`}>Ask for a new check after</label>
      <div className="flex flex-wrap items-center gap-3"><select id="months" value={n} onChange={(e) => setN(e.target.value)} className={`${inputCls} !w-40`}>{[...new Set([3, 6, 12, 18, 24, d.settings.check_months])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{m} months</option>)}</select><button disabled={busy} className={btnCta}>Save</button>{mark}</div>
      <p className={`!mb-0 mt-2 text-[13px] ${muted}`}>Marking a doc as checked sets its next check-by date.</p>
    </form>
  );
}

function Deleted({ d, reload }: { d: AdminData; reload: () => Promise<void> }) {
  const { reload: reboot } = useDocs();
  const { save, busy, mark } = useSave();
  return (
    <section className={`${card} overflow-hidden`}>
      <div className="p-4 sm:px-5"><h2 className={`${sectionTitle} !my-0`}>Deleted pages and links</h2>{mark}</div>
      <ul className="!m-0 !list-none !p-0">{d.deleted.map((x) => <li key={x.id} className="flex flex-wrap items-center gap-3 border-t border-[color:var(--t-row-line)] px-4 py-2.5 sm:px-5"><Badge d={x} /><span className="min-w-0 flex-1"><b className="block break-words text-sm font-semibold">{x.title}</b><span className={`text-[12.5px] ${muted}`}>{dot(`Deleted ${new Date(x.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`, x.by && `by ${x.by}`)}</span></span>
        <button type="button" disabled={busy} className={btnSmall} onClick={() => save(async () => { await rpc("doc_restore", { p_id: x.id }); await reload(); await reboot(); }, "✓ Put back")}>Put back</button></li>)}</ul>
      {!d.deleted.length && <Empty>Nothing has been deleted.</Empty>}
    </section>
  );
}
