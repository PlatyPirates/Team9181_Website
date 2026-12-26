"use client";
// Where a page's own folder goes in Google Drive. Left alone, the portal sorts it.
import Link from "next/link";
import { useState } from "react";
import { FolderPicker } from "@/app/portal/events/_components/FolderPicker";
import { seasonLabel } from "@/lib/docs";
import { rpc } from "@/lib/inventory-client";
import type { Labels } from "./bits";
import { useDocs, useLoad } from "./shell";
import { btnSmall, lbl, linkBtn, muted } from "./ui";

/** null = let the portal sort it. */
export type Place = { id: string; path: string } | null;
interface Now { on: boolean; private: boolean; path: string | null; folder: string | null }

/** `value` is undefined until someone changes it. */
export function PlacePick({ id, labels, value, onChange }: { id: string; labels: Labels; value: Place | undefined; onChange: (p: Place) => void }) {
  const { can, topicPath } = useDocs();
  const [open, setOpen] = useState(false);
  const { data } = useLoad(`place:${id}`, () => (can("place") ? rpc<Now | null>("doc_page_place", { p_id: id }) : Promise.resolve(null)));
  if (!data) return null;
  if (!data.on) return can("folders") ? <div><div className={`${lbl} mb-1`}>Folder in Drive</div><p className={`!m-0 text-[13px] ${muted}`}>Pages aren&apos;t saved in Drive yet. <Link href="/portal/documentation/settings">Pick a folder in Settings</Link>.</p></div> : null;
  const some = (labels.audience ?? "everyone") !== "everyone", picked = value === undefined ? data.path : value?.path ?? null;
  const top = labels.type === "notebook" ? "Engineering notebook" : labels.topics[0] ? topicPath(labels.topics[0]).split(" › ")[0] : "No topic";
  return (
    <div>
      <div className={`${lbl} mb-1`}>Folder in Drive</div>
      <p className="!m-0 break-words text-sm">{picked ?? `Automatic: Portal copies / ${top} / ${labels.season ? seasonLabel(labels.season) : "Every season"}`}</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <button type="button" className={btnSmall} aria-expanded={open} onClick={() => setOpen(!open)}>{picked ? "Change" : "Pick a folder"}</button>
        {picked && <button type="button" className={`${linkBtn} text-[13px]`} onClick={() => { onChange(null); setOpen(false); }}>Back to automatic</button>}
        {data.folder && <a href={`https://drive.google.com/drive/folders/${encodeURIComponent(data.folder)}`} target="_blank" rel="noopener noreferrer" className="text-[13px]">Open in Drive</a>}
      </div>
      {open && <div className="mt-2"><FolderPicker src="/api/documentation/places" onCancel={() => setOpen(false)} onPick={(fid, path) => { onChange({ id: fid, path }); setOpen(false); }} /></div>}
      <p className={`!mb-0 mt-1.5 text-xs ${muted}`}>{picked && some ? (data.private ? "Not everyone may see this page, so the folder is only used if it's in the same drive as the private copies. Otherwise it goes with those." : "Not everyone may see this page, and there's no private place for copies yet, so it isn't saved in this folder.")
        : `The page gets its own folder there, with its text, photos and videos. ${value !== undefined || !data.folder ? "It's made, or moves, a little while after you save." : ""}`}</p>
    </div>
  );
}
