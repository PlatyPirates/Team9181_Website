"use client";
// Browse the team Google Drive and pick a folder.
import { useEffect, useState } from "react";
import { btnCta, btnGhost, btnSmall, muted } from "./ui";

type F = { id: string; name: string };

export function FolderPicker({ eventId, src = "/api/events/drive/folders", onPick, onCancel }: { eventId?: string; /** Another app's own list, with its own permission check. */ src?: string; onPick: (id: string, path: string, driveId: string) => void; onCancel: () => void }) {
  const [trail, setTrail] = useState<F[]>([]);
  const [list, setList] = useState<F[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const here = trail.at(-1);
  useEffect(() => {
    let live = true;
    const p = new URLSearchParams();
    if (here) p.set("parent", here.id);
    if (eventId) p.set("event", eventId);
    fetch(`${src}?${p}`, { cache: "no-store" })
      .then(async (r) => {
        const j = (await r.json().catch(() => ({}))) as { folders?: F[]; error?: string };
        if (!live) return;
        if (!r.ok) { setErr(j.error ?? "Couldn't read Google Drive."); setList([]); } else { setErr(null); setList(j.folders ?? []); }
      })
      .catch(() => live && setErr("Couldn't read Google Drive."));
    return () => { live = false; setList(null); };
  }, [here, eventId, src]);
  return (
    <div className="rounded-lg border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] p-3">
      <nav className="flex flex-wrap items-center gap-1 text-sm" aria-label="Folder path">
        <button type="button" className="underline" onClick={() => setTrail([])}>Drives</button>
        {trail.map((f, i) => (
          <span key={f.id} className="flex items-center gap-1">
            <span className={muted}>/</span>
            <button type="button" className={i === trail.length - 1 ? "font-semibold" : "underline"} onClick={() => setTrail(trail.slice(0, i + 1))}>{f.name}</button>
          </span>
        ))}
      </nav>
      <ul className="mt-2 max-h-72 overflow-y-auto rounded border border-[color:var(--p-border)]">
        {list == null ? <li className={`px-3 py-2 text-sm ${muted}`}>Loading…</li>
          : list.length ? list.map((f) => (
            <li key={f.id}>
              <button type="button" className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-[color:var(--p-hint-bg)]" onClick={() => setTrail([...trail, f])}>
                <span aria-hidden>📁</span><span className="min-w-0 truncate">{f.name}</span>
              </button>
            </li>
          )) : <li className={`px-3 py-2 text-sm ${muted}`}>{err ?? "No folders in here."}</li>}
      </ul>
      {!here && list?.length === 1 && list[0]!.id === "root" && (
        <p className={`mt-2 text-sm ${muted}`}>The connected Google account isn&apos;t in any Shared drives. Add it as a member of the drive in Google Drive, or reconnect with the right account in Team Events, Admin, Settings.</p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className={btnCta} disabled={!here}
          onClick={() => here && onPick(here.id, trail.map((f) => f.name).join(" / "), trail[0]!.id)}>
          {here ? `Use "${here.name}"` : "Open a drive first"}
        </button>
        <button type="button" className={btnGhost} onClick={onCancel}>Cancel</button>
        {trail.length > 0 && <button type="button" className={btnSmall} onClick={() => setTrail(trail.slice(0, -1))}>↑ Up</button>}
      </div>
    </div>
  );
}
