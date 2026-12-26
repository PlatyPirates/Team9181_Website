"use client";
// Shows a portal page to members, with its photos and videos.
import { useState } from "react";
import FileImage from "@/components/FileImage";
import { DocWords } from "@/components/docs/DocWords";
import { driveFrames, youtube, type Rich } from "@/lib/docs";
import { picturesIn } from "@/lib/docs-markdown";
import { errMsg, rpc } from "@/lib/inventory-client";
import { getAccess } from "../actions";
import { useUrls } from "./bits";
import { linkBtn } from "./ui";

/** Where a page's picture loads from: one added to the page, one picked from Media, or an older one still in Supabase. A video gives its still. */
export const pictureSrc = (a: Record<string, unknown>, urls: Record<string, string>): string | null =>
  typeof a.link === "string" ? youtube(a.link)?.still ?? null : typeof a.file === "string" ? `/api/documentation/file/${encodeURIComponent(a.file)}` : typeof a.path === "string" ? urls[a.path] ?? null : typeof a.media === "string" ? `/api/documentation/media/${encodeURIComponent(a.media)}` : null;

/** A video's still. Drive needs a few minutes to make one, so there may be none yet. */
export function VideoStill({ src, className }: { src: string; className: string }) {
  const [bad, setBad] = useState(false);
  // eslint-disable-next-line @next/next/no-img-element -- served by our own route, sized already
  return bad ? null : <img src={src} alt="" onError={() => setBad(true)} className={className} />;
}

/** A video on a page, from Drive or YouTube. It plays inside the page once someone presses play. */
export function Video({ a }: { a: Record<string, unknown> }) {
  const yt = youtube(a.link), [on, setOn] = useState(false), [drive, setDrive] = useState<string | null>(null), [note, setNote] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const file = typeof a.file === "string" ? a.file : null, media = typeof a.media === "string" ? a.media : null, name = typeof a.alt === "string" && a.alt ? a.alt : "video", src = pictureSrc(a, {});
  const act = async (run: () => Promise<void>) => { setBusy(true); setNote(null); try { await run(); } catch (e) { setNote(errMsg(e)); } finally { setBusy(false); } };
  const play = () => act(async () => { const r = await rpc<{ drive: string } | null>("doc_drive_of", { p_file: file, p_media: media }); if (!r) throw new Error("That video isn't here any more."); setDrive(r.drive); });
  const f = drive ? driveFrames(drive, "video/mp4") : null;
  return (
    <div className="max-w-3xl">
      {yt && on ? <iframe src={`${yt.embed}&autoplay=1`} title={name} allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" className="aspect-video w-full rounded-[10px] border-0 bg-black" />
        : f ? <iframe key={busy ? "wait" : "play"} src={f.view} title={name} allow="autoplay; fullscreen" allowFullScreen className="aspect-video w-full rounded-[10px] border-0 bg-black" />
        : <button type="button" disabled={busy} onClick={yt ? () => setOn(true) : play} aria-label={`Play ${name}`} className="relative block aspect-video w-full overflow-hidden rounded-[10px] bg-[#221d1b]">
            {src && <VideoStill src={src} className="absolute inset-0 size-full object-contain" />}
            {yt && <span className="absolute left-2 top-2 rounded bg-black/65 px-2 py-0.5 text-xs font-semibold text-white">YouTube</span>}
            <span aria-hidden className="absolute inset-0 m-auto grid size-14 place-items-center rounded-full bg-black/65 pl-1 text-xl text-white ring-2 ring-white/60">▶</span></button>}
      {f && <p className="mt-1.5 text-[13px] text-[color:var(--t-muted)] print:hidden">A new video takes Google a few minutes to get ready. Google says no? <button type="button" disabled={busy} className={linkBtn} onClick={() => act(async () => { const r = await getAccess(media, file ?? undefined); setNote(r.error ?? "✓ You can watch it now."); })}>Get access</button> or <a href={f.open} target="_blank" rel="noopener noreferrer">open it in Drive</a>.</p>}
      {note && <p role="status" className="mt-1 text-[13px]">{note}</p>}
    </div>
  );
}

/** `now`: load every picture right away, for printing. */
export function DocBody({ doc, now }: { doc: Rich; now?: boolean }) {
  const urls = useUrls(picturesIn(doc).map((a) => (typeof a.path === "string" ? a.path : null)));
  const picture = (a: Record<string, unknown>, alt: string) => {
    if (a.video) return <Video a={a} />;
    const src = pictureSrc(a, urls);
    return src ? <FileImage src={src} alt={alt || "Picture"} loading={now ? "eager" : "lazy"} /> : <span className="block h-40 animate-pulse rounded-[10px] bg-[color:var(--t-chip)]" />;
  };
  return <div className="doc-prose"><DocWords doc={doc} picture={picture} /></div>;
}
