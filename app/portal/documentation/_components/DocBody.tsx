"use client";
// Draws a portal page. Only the kinds listed here are drawn, so nothing saved in a page can run as code.
import { useState, type CSSProperties, type ReactNode } from "react";
import FileImage from "@/components/FileImage";
import { driveFrames, safeHref, youtube, type Rich } from "@/lib/docs";
import { TONES, picturesIn, type Tone } from "@/lib/docs-markdown";
import { cellShare, layDir, pictureBox } from "@/lib/page-layout";
import { errMsg, rpc } from "@/lib/inventory-client";
import { getAccess } from "../actions";
import { useUrls } from "./bits";
import { linkBtn } from "./ui";

export const toneOf = (t: unknown): Tone => (typeof t === "string" && t in TONES ? (t as Tone) : "note");
export const TONE_CLS: Record<Tone, string> = { note: "doc-call doc-call-note", tip: "doc-call doc-call-tip", warning: "doc-call doc-call-warning" };

function marked(n: Rich, key: number): ReactNode {
  let out: ReactNode = n.text ?? "";
  for (const m of n.marks ?? []) {
    if (m.type === "bold") out = <strong>{out}</strong>;
    else if (m.type === "italic") out = <em>{out}</em>;
    else if (m.type === "underline") out = <u>{out}</u>;
    else if (m.type === "strike") out = <s>{out}</s>;
    else if (m.type === "code") out = <code>{out}</code>;
    else if (m.type === "link") {
      const href = safeHref(m.attrs?.href);
      if (href) out = href.startsWith("/") ? <a href={href}>{out}</a> : <a href={href} target="_blank" rel="noopener noreferrer nofollow">{out}</a>;
    }
  }
  return <span key={key}>{out}</span>;
}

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

const blank = (n: Rich | undefined) => n?.type === "paragraph" && !n.content?.length;

function draw(n: Rich, key: number, urls: Record<string, string>, now?: boolean): ReactNode {
  const kids = (n.content ?? []).map((c, i) => draw(c, i, urls, now));
  switch (n.type) {
    case "text": return marked(n, key);
    case "paragraph": return <p key={key}>{kids.length ? kids : <br />}</p>;
    case "heading": return n.attrs?.level === 3 ? <h3 key={key}>{kids}</h3> : <h2 key={key}>{kids}</h2>;
    case "hardBreak": return <br key={key} />;
    case "bulletList": return <ul key={key}>{kids}</ul>;
    case "orderedList": return <ol key={key} start={typeof n.attrs?.start === "number" ? n.attrs.start : undefined} style={{ counterReset: `step ${(Number(n.attrs?.start) || 1) - 1}` }}>{kids}</ol>;
    case "listItem": return <li key={key}>{kids}</li>;
    case "blockquote": return <blockquote key={key}>{kids}</blockquote>;
    case "horizontalRule": return <hr key={key} />;
    case "codeBlock": return <pre key={key}><code>{(n.content ?? []).map((c) => c.text ?? "").join("")}</code></pre>;
    case "callout": { const t = toneOf(n.attrs?.tone); return <div key={key} className={TONE_CLS[t]}><strong>{TONES[t]}</strong>{kids}</div>; }
    case "layout": return <div key={key} data-lay={layDir(n.attrs?.dir)}>{kids}</div>;
    // The empty line the editor keeps under a photo, for typing, isn't part of the page.
    case "cell": return <div key={key} data-cell="" style={{ "--g": cellShare(n.attrs?.g) } as CSSProperties}>{blank(n.content?.at(-1)) ? kids.slice(0, -1) : kids}</div>;
    case "picture": {
      const src = pictureSrc(n.attrs ?? {}, urls), alt = typeof n.attrs?.alt === "string" ? n.attrs.alt : "";
      const { size, side } = pictureBox(n.attrs ?? {}), box = { "data-pic": "", "data-side": side ?? "", "data-sized": size ? "1" : "", style: { "--w": size ? `${size}%` : "auto" } as CSSProperties };
      if (n.attrs?.video) return <figure key={key} {...box}><Video a={n.attrs} />{alt && <figcaption>{alt}</figcaption>}</figure>;
      return <figure key={key} {...box}>{src ? <FileImage src={src} alt={alt || "Picture"} loading={now ? "eager" : "lazy"} /> : <span className="block h-40 animate-pulse rounded-[10px] bg-[color:var(--t-chip)]" />}{alt && <figcaption>{alt}</figcaption>}</figure>;
    }
    default: return null;
  }
}

/** `now`: load every picture right away, for printing. */
export function DocBody({ doc, now }: { doc: Rich; now?: boolean }) {
  const urls = useUrls(picturesIn(doc).map((a) => (typeof a.path === "string" ? a.path : null)));
  return <div className="doc-prose">{(doc.content ?? []).map((n, i) => draw(n, i, urls, now))}</div>;
}
