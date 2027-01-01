"use client";
// Write-up for hours tracked outside meetings: a few words on what was done, the start and
// end when those were wrong, and a photo when the Lead turns it on, all as one request. The
// photo goes straight from the browser to the private "attendance" bucket, under the member's
// own folder.
import { useState } from "react";
import { createClient } from "@/utils/supabase/client";
import { shrinkPhoto } from "@/lib/receipt-photo";
import { clock, dayLabel, duration, type HoursFormat } from "@/lib/attendance";
import { saveEntry } from "../actions";
import { TimesFields, useTimes } from "./times";

export type PhotoMode = "off" | "optional" | "required";

export interface NeedsNote {
  id: string;
  started_at: string;
  ended_at: string | null;
  note: string | null;
  review: string | null;
  review_note: string | null;
  photo_path?: string | null;
}

const MAX_BYTES = 10 * 1024 * 1024;
const PHOTO_KB = 2048;

/** Two inputs because `capture` skips the gallery on phones, and without it some Android phones offer no camera. */
function PhotoPick({ required, had, file, onPick }: { required: boolean; had: boolean; file: File | null; onPick: (f: File | null) => void }) {
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) onPick(f);
  };
  const btn = "cursor-pointer rounded-lg border border-[color:var(--p-border-strong)] px-3 py-2 text-sm font-semibold text-[color:var(--p-accent)] focus-within:outline-2 focus-within:outline-[color:var(--p-accent)]";
  return (
    <div role="group" aria-label="Photo" className="text-sm text-[color:var(--p-text)]">
      <div>Photo {required ? "(required)" : "(optional)"}</div>
      <div className="mt-1 flex flex-wrap gap-2">
        <label className={btn}>Choose a photo<input type="file" accept="image/*" className="sr-only" onChange={pick} /></label>
        <label className={btn}>Take a photo<input type="file" accept="image/*" capture="environment" className="sr-only" onChange={pick} /></label>
      </div>
      {file ? (
        <p className="mt-1 break-all text-[color:var(--p-text-muted)]">
          {file.name}
          <button type="button" onClick={() => onPick(null)} className="ml-2 font-semibold text-[color:var(--p-accent)] underline">Remove</button>
        </p>
      ) : had && <p className="mt-1 text-[color:var(--p-text-muted)]">A photo is already attached. A new one replaces it.</p>}
    </div>
  );
}

async function uploadPhoto(uid: string, sessionId: string, file: File): Promise<string> {
  const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "jpg";
  const path = `${uid}/${sessionId}-${Date.now().toString(36)}.${ext}`;
  const { error } = await createClient().storage.from("attendance").upload(path, file, { contentType: file.type || "image/jpeg", upsert: false });
  if (error) throw new Error(error.message);
  return path;
}

export function NoteForm({ uid, session, photoMode, onDone, autoFocus, editTimes, startAt, fmt = "d2" }: {
  /** Show the times right away instead of behind "Wrong times?". */
  editTimes?: boolean;
  /** A suggested start, if it isn't the entry's own. */
  startAt?: string;
  fmt?: HoursFormat;
  uid: string;
  session: NeedsNote;
  photoMode: PhotoMode;
  onDone?: () => void;
  autoFocus?: boolean;
}) {
  const [why, setWhy] = useState("");
  const [note, setNote] = useState(session.note ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [showTimes, setShowTimes] = useState(!!editTimes);
  const times = useTimes(startAt ?? session.started_at, session.ended_at);
  const running = !session.ended_at && !times.end;
  const waiting = session.review === "pending";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!running && note.trim().length < 5) { setErr("Write a few words about what you did."); return; }
    if (!running && photoMode === "required" && !file && !session.photo_path) { setErr("Add a photo of what you worked on."); return; }
    setBusy(true);
    try {
      const photo = file && photoMode !== "off" ? await shrinkPhoto(file, PHOTO_KB) : null;
      if (photo && photo.size > MAX_BYTES) throw new Error("That photo is over 10 MB.");
      const path = photo ? await uploadPhoto(uid, session.id, photo) : null;
      const fd = new FormData();
      for (const [k, v] of Object.entries({ session: session.id, start: times.start, end: times.end, description: note, reason: why, photo: path ?? "" })) fd.set(k, v);
      const r = await saveEntry({}, fd);
      if (r.error) throw new Error(r.error);
      setSent(r.message ?? "Sent for approval.");
      onDone?.();
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Couldn't send it.");
    } finally {
      setBusy(false);
    }
  };

  const len = session.ended_at ? duration(Date.parse(session.ended_at) - Date.parse(session.started_at), fmt) : null;
  if (sent) return <p role="status" className="text-sm font-semibold text-[color:var(--p-text)]">{sent}</p>;
  return (
    <form onSubmit={submit} className="space-y-2">
      <div className="text-sm text-[color:var(--p-text-muted)]">
        {dayLabel(session.started_at)} · {clock(session.started_at)} – {session.ended_at ? clock(session.ended_at) : "now"}{len ? ` (${len})` : ""}
        {!showTimes && <button type="button" onClick={() => setShowTimes(true)} className="ml-2 font-semibold text-[color:var(--p-accent)] underline">Wrong times?</button>}
      </div>
      {waiting && <p className="rounded bg-[color:var(--p-hint-bg)] px-2 py-1 text-sm text-[color:var(--p-text)]">This is waiting for approval. Saving changes that same request, and nobody is alerted again.</p>}
      {showTimes && <TimesFields times={times} open={!session.ended_at} fmt={fmt} />}
      {session.review === "declined" && session.review_note && (
        <p className="rounded bg-[color:var(--p-hint-bg)] px-2 py-1 text-sm text-[color:var(--p-text)]">Declined: {session.review_note}</p>
      )}
      <label className="block text-sm font-semibold text-[color:var(--p-text)]">
        What did you work on?
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={1000} autoFocus={autoFocus}
          placeholder="For example: wired the new intake motor and tested it with Programming."
          className="portal-surface mt-1 w-full rounded-lg border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] px-3 py-2 font-normal text-[color:var(--p-text)]" />
      </label>
      {showTimes && (
        <label className="block text-sm font-semibold text-[color:var(--p-text)]">
          Why did the times change? (optional)
          <input value={why} onChange={(e) => setWhy(e.target.value)} maxLength={500} placeholder="For example: forgot to stop tracking."
            className="portal-surface mt-1 w-full rounded-lg border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] px-3 py-2 font-normal text-[color:var(--p-text)]" />
        </label>
      )}
      {!running && photoMode !== "off" && (
        <PhotoPick required={photoMode === "required"} had={!!session.photo_path} file={file} onPick={setFile} />
      )}
      {err && <p className="text-sm text-[color:var(--p-error-text)]">{err}</p>}
      <button type="submit" disabled={busy}
        className="rounded-lg bg-[color:var(--p-cta-bg)] px-4 py-2 text-sm font-bold text-[color:var(--p-cta-text)] disabled:opacity-50">
        {busy ? "Saving…" : running ? "Save start time" : waiting ? "Save changes" : "Send for approval"}
      </button>
    </form>
  );
}

/** Tracked sessions still waiting for the member's write-up (or declined and editable). */
export function NeedsNoteList({ uid, items, photoMode, fmt = "d2" }: { uid: string; items: NeedsNote[]; photoMode: PhotoMode; fmt?: HoursFormat }) {
  const [open, setOpen] = useState<string | null>(items.length === 1 ? items[0].id : null);
  if (!items.length) return null;
  return (
    <section className="portal-surface rounded-2xl border-2 border-[#4338ca] bg-[color:var(--p-surface)] p-5">
      <h2 className="font-display text-xl font-bold text-[color:var(--p-text)]">Tell us what you worked on</h2>
      <p className="mt-1 text-sm text-[color:var(--p-text-muted)]">
        These hours were tracked outside a meeting. They count once you add a short write-up and someone approves it.
      </p>
      <ul className="mt-3 divide-y divide-[color:var(--p-border)]">
        {items.map((s) => (
          <li key={s.id} className="py-3">
            {open === s.id ? (
              <NoteForm uid={uid} session={s} photoMode={photoMode} fmt={fmt} />
            ) : (
              <button type="button" onClick={() => setOpen(s.id)} className="flex w-full items-center justify-between gap-2 text-left text-sm text-[color:var(--p-text)]">
                <span>{dayLabel(s.started_at)} · {clock(s.started_at)} – {s.ended_at ? clock(s.ended_at) : "now"}{s.review === "declined" ? " · declined" : ""}</span>
                <span className="font-semibold text-[color:var(--p-accent)]">Add write-up →</span>
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
