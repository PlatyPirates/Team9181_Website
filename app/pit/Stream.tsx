"use client";
// The pit screen's live stream page: the event's YouTube stream, with our own next match above it so a call to the
// queue isn't missed while watching.
import { useEffect, useState } from "react";
import { callFor, colorOf, isRed, streamEmbed, type Row } from "@/lib/match-day";
import { cta, ghost, input, useSaving } from "./Batteries";

export function StreamPage({ url, next, now, canSet, save, onPit }: { url: string | null; next: Row | undefined; now: number; canSet: boolean; save: (url: string | null) => Promise<void>; onPit: () => void }) {
  const src = url ? streamEmbed(url) : null;
  const [edit, setEdit] = useState(false);
  const [text, setText] = useState(url ?? "");
  const { busy, run, note } = useSaving();
  // A video in a page keeps every touch to itself, so on touch screens a clear layer over it catches swipes. A tap lifts
  // the layer for a while, to reach the video's own buttons.
  const [lifted, setLifted] = useState(false);
  useEffect(() => { if (!lifted) return; const t = setTimeout(() => setLifted(false), 8000); return () => clearTimeout(t); }, [lifted]);
  const call = next && callFor(next, now), queue = next?.state === "queue";
  return (
    <main className="flex min-h-0 flex-1 flex-col gap-[0.7em] px-[1.2em] pb-[0.8em]">
      {next && call && (
        <button type="button" onClick={onPit} aria-label={`${next.name}: ${call.title}, ${call.big}. Back to the pit page.`} className={`flex w-full flex-wrap items-center gap-x-[1em] gap-y-[0.2em] rounded-[0.7em] border-[0.35em] px-[0.9em] py-[0.35em] text-left text-white ${queue ? "border-[#ffcf33]" : "border-transparent"}`} style={{ background: colorOf(next) }}>
          <b className="text-[1.5em] leading-tight">{next.name}</b><span className="font-semibold">{isRed(next) ? "Red" : "Blue"} bumpers</span>
          <span role="status" className="flex flex-wrap items-center gap-x-[0.7em] sm:ml-auto"><span className={queue ? "rounded-full bg-[#ffcf33] px-[0.8em] font-semibold text-[#1f1503]" : ""}>{call.title}</span><b className="text-[1.5em] leading-tight">{call.big}</b></span>
        </button>
      )}
      {src && !edit ? (
        <>
          <div className="relative aspect-video w-full lg:aspect-auto lg:min-h-0 lg:flex-1">
            <iframe key={src} src={src} title="Live stream of the event" referrerPolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen className="absolute inset-0 size-full rounded-[0.7em] border-0 bg-black" />
            {!lifted && <div data-swipe className="absolute inset-0 hidden pointer-coarse:block" onClick={() => setLifted(true)} />}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-[1em] gap-y-[0.4em] text-[0.85em]">
            <span className="text-[color:var(--p-text-muted)]">It starts muted. <span className="pointer-coarse:hidden">Click the video for its sound button.</span><span className="hidden pointer-coarse:inline">Tap the video once, then use its own buttons for sound.</span></span>
            {canSet && <button type="button" className="min-h-10 font-semibold underline" onClick={() => { setText(url ?? ""); setEdit(true); }}>Change the link</button>}
          </div>
        </>
      ) : (
        <form className="m-auto grid w-full max-w-[36rem] gap-4 rounded-2xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-6 text-base" onSubmit={(e) => { e.preventDefault(); const t = text.trim(); run(() => save(t ? (/^https?:/i.test(t) ? t.replace(/^http:/i, "https:") : `https://${t}`) : null), () => setEdit(false)); }}>
          <h2 className="m-0 font-display text-2xl font-bold !text-[color:var(--p-text)]">Live stream</h2>
          {canSet ? <>
            <label className="font-bold">YouTube link for this event<input className={`${input} mt-1`} inputMode="url" placeholder="https://www.youtube.com/watch?v=…" value={text} onChange={(e) => setText(e.target.value)} /></label>
            {text.trim() && !streamEmbed(text) && <p className="mb-0 text-[color:var(--p-error-text)]">{/youtube\.com\/(@|c\/|user\/)/i.test(text) ? "That's a channel page. Open the live video itself and copy its link." : "That doesn't look like a YouTube video link."}</p>}
            {note}
            <div className="flex flex-wrap gap-3"><button className={cta} disabled={busy || (text.trim() ? !streamEmbed(text) : !url)}>{busy ? "Saving…" : text.trim() || !url ? "Save" : "Remove the stream"}</button>{edit && <button type="button" className={ghost} onClick={() => setEdit(false)}>Cancel</button>}</div>
          </> : <p className="mb-0">Pick a current event first, in Competition → Admin → Events.</p>}
        </form>
      )}
    </main>
  );
}
