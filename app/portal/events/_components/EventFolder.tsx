"use client";
// Event page: where this event's uploads go, and (organizers) pick another folder.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { driveFolderUrl } from "@/lib/events";
import { setEventFolder } from "../actions";
import { FolderPicker } from "./FolderPicker";
import { muted } from "./ui";

export function EventFolder({ eventId, id, path, picked, manages }: { eventId: string; id: string | null; path: string | null; picked: boolean; manages: boolean }) {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const save = (fid: string | null, p: string | null) => start(async () => {
    const r = await setEventFolder(eventId, fid, p);
    setMsg(r.error ?? null);
    setOpen(false);
    router.refresh();
  });
  return (
    <div className="mt-3 space-y-2 text-xs">
      <p className={muted}>
        Folder: {id ? <a className="underline" href={driveFolderUrl(id)} target="_blank" rel="noreferrer">{path || "open in Drive"}</a> : "made automatically on the first upload"}
        {picked ? " (picked)" : ""}
      </p>
      {manages && (
        <p className="flex flex-wrap gap-3">
          <button type="button" className="underline" disabled={pending} onClick={() => setOpen(!open)}>{open ? "Close" : "Choose a folder"}</button>
          {picked && <button type="button" className="underline" disabled={pending} onClick={() => save(null, null)}>Use the automatic folder</button>}
        </p>
      )}
      {msg && <p className="text-[color:var(--p-error-text)]" role="alert">{msg}</p>}
      {open && <FolderPicker eventId={eventId} onCancel={() => setOpen(false)} onPick={(fid, p) => save(fid, p)} />}
    </div>
  );
}
