// Draws a section's blocks for learners (and the editor's preview).
import type { CSSProperties } from "react";
import RichText from "./RichText";
import { CopyButton, ZoomImage } from "./ClientBits";
import Interactive from "./Interactive";
import { highlight } from "./highlight";
import { CALLOUT_TONES, CODE_LANGS, driveFile, fmtSize, safeUrl, videoEmbed, type Block, type ImageSrc, type PicPlace } from "@/lib/training";
import { cellShare, layDir, pictureBox } from "@/lib/page-layout";

export type UrlMap = Record<string, string>;

export const srcUrl = (src: ImageSrc | null | undefined, urls: UrlMap): string | null =>
  !src ? null : src.kind === "url" ? safeUrl(src.url) : urls[src.path] ?? null;

function hostOf(u: string) {
  try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; }
}

/** What the styles need to size and place an image or video. Nothing for one that was never changed. */
function picProps(b: PicPlace) {
  const { size, side } = pictureBox(b);
  return size || side ? { "data-pic": "", "data-side": side ?? "center", "data-sized": size ? "1" : "", style: { "--w": size ? `${size}%` : "auto" } as CSSProperties } : {};
}

export function BlockView({ b, urls }: { b: Block; urls: UrlMap }) {
  switch (b.type) {
    case "heading":
      if (!b.text.trim()) return null;
      return b.level === 3
        ? <h3 id={b.id} className="mt-6 font-display text-lg font-bold text-[color:var(--p-text)]">{b.text}</h3>
        : <h2 id={b.id} className="mt-8 font-display text-2xl font-bold text-[color:var(--p-text)]">{b.text}</h2>;
    case "text":
      return <RichText doc={b.doc} className="mt-3" />;
    case "callout": {
      const t = CALLOUT_TONES.find((x) => x.value === b.tone) ?? CALLOUT_TONES[0]!;
      return (
        <aside className="mt-4 flex gap-3 rounded-lg border-l-4 bg-[color:var(--p-hint-bg)] p-3" style={{ borderColor: t.color }}>
          <span aria-hidden className="text-lg leading-6">{t.icon}</span>
          <div className="min-w-0 flex-1">
            <b className="font-mono text-[0.65rem] uppercase tracking-[0.12em]" style={{ color: t.color }}>{t.label}</b>
            <RichText doc={b.doc} className="[&>p:first-child]:mt-0" />
          </div>
        </aside>
      );
    }
    case "image": {
      const url = srcUrl(b.src, urls);
      if (!url) return null;
      return (
        <figure className="mt-5" {...picProps(b)}>
          <ZoomImage src={url} alt={b.alt || b.caption} zoom={b.zoom} />
          {b.caption && <figcaption className="mt-2 text-center text-sm text-[color:var(--p-text-muted)]">{b.caption}</figcaption>}
        </figure>
      );
    }
    case "video": {
      const embed = videoEmbed(b.url, b.start);
      const drive = driveFile(b.url);
      if (!embed) return b.url ? <p className="mt-4"><a href={b.url} target="_blank" rel="noopener noreferrer">Watch the video ↗</a></p> : null;
      return (
        <figure className="mt-5" {...picProps(b)}>
          <div className="relative aspect-video overflow-hidden rounded-lg bg-black">
            <iframe src={embed} title={b.caption || "Video"} className="absolute inset-0 size-full" loading="lazy"
              allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin" />
          </div>
          {drive && (
            <p className="mt-2 text-right text-xs text-[color:var(--p-text-muted)]">
              Not playing? <a href={drive.open} target="_blank" rel="noopener noreferrer">Open in Google Drive ↗</a> and sign in with the Google account you use for the team drive.
            </p>
          )}
          {b.caption && <figcaption className="mt-2 text-center text-sm text-[color:var(--p-text-muted)]">{b.caption}</figcaption>}
        </figure>
      );
    }
    case "code": {
      if (!b.code) return null;
      const lang = CODE_LANGS.find((l) => l.value === b.lang)?.label ?? "Code";
      return (
        <div className="mt-4 overflow-hidden rounded-lg bg-[#1e1b24] text-[#ece7f2]">
          <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-1.5">
            <span className="font-mono text-[0.7rem] text-white/70">{b.filename || lang}</span>
            <CopyButton text={b.code} />
          </div>
          <pre className="trn-code overflow-x-auto p-3 text-[0.82rem] leading-relaxed"><code dangerouslySetInnerHTML={{ __html: highlight(b.code, b.lang) }} /></pre>
        </div>
      );
    }
    case "file": {
      const url = b.path ? urls[b.path] : null;
      if (!b.path) return null;
      return (
        <div className="portal-surface mt-4 flex items-center gap-3 rounded-lg border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-3">
          <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded bg-[color:var(--p-hint-bg)] font-mono text-[0.6rem] font-bold uppercase text-[color:var(--p-accent)]">
            {(b.name.split(".").pop() || "file").slice(0, 4)}
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold text-[color:var(--p-text)]">{b.name}</div>
            <div className="text-xs text-[color:var(--p-text-muted)]">{[fmtSize(b.size), b.note].filter(Boolean).join(" · ")}</div>
          </div>
          {url && <a href={url} download={b.name} target="_blank" rel="noopener noreferrer" className="shrink-0 rounded border border-[color:var(--p-border-strong)] px-3 py-1.5 text-sm font-semibold text-[color:var(--p-accent)] no-underline hover:bg-[color:var(--p-hint-bg)]">Download</a>}
        </div>
      );
    }
    case "link": {
      const url = safeUrl(b.url);
      if (!url) return null;
      return (
        <a href={url} target="_blank" rel="noopener noreferrer"
          className="portal-surface mt-4 block rounded-lg border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-3 no-underline hover:border-[color:var(--p-border-strong)]">
          <div className="font-semibold text-[color:var(--p-accent)]">{b.title || hostOf(url)} ↗</div>
          {b.note && <div className="mt-0.5 text-sm text-[color:var(--p-text)]">{b.note}</div>}
          <div className="mt-0.5 font-mono text-[0.65rem] text-[color:var(--p-text-faint)]">{hostOf(url)}</div>
        </a>
      );
    }
    case "layout":
      return !b.cells.length ? null : (
        <div data-lay={layDir(b.dir)} className="mt-5">
          {b.cells.map((c) => <div key={c.id} data-cell="" className="trn-flow" style={{ "--g": cellShare(c.g) } as CSSProperties}>{c.blocks.map((x) => <BlockView key={x.id} b={x} urls={urls} />)}</div>)}
        </div>
      );
    case "divider":
      return <hr className="my-6 border-[color:var(--p-border)]" />;
    case "quiz":
    case "check":
    case "task":
      return <Interactive b={b} />;
    case "embed": {
      const r = b.resolved;
      if (!r) return b.module_id ? <p className="mt-4 text-sm text-[color:var(--p-text-faint)]">A shared section that isn&apos;t available any more.</p> : null;
      return (
        <section className="mt-5 rounded-xl border border-dashed border-[color:var(--p-border-strong)] p-4">
          <div className="font-mono text-[0.62rem] uppercase tracking-[0.12em] text-[color:var(--p-accent)]">
            From <a href={`/portal/training/m/${r.module_slug}`} className="underline">{r.module_title}</a>{r.section_title ? ` · ${r.section_title}` : ""}
          </div>
          <SectionBody blocks={r.blocks} urls={urls} />
        </section>
      );
    }
  }
}

const SPAN: Record<string, string> = { half: "sm:col-span-6", third: "sm:col-span-4", quarter: "sm:col-span-6 lg:col-span-3" };

/**
 * Blocks with a width (half, third, quarter) share a 12-column row with the blocks around them that have one; phones stack.
 * The rest follow each other in the page, so words can go beside an image placed on the left or right.
 */
export function SectionBody({ blocks, urls }: { blocks: Block[]; urls: UrlMap }) {
  const runs: Block[][] = [];
  for (const b of blocks) { const last = runs.at(-1); if (last && !!last[0]!.w === !!b.w) last.push(b); else runs.push([b]); }
  return (
    <div className="min-w-0">
      {runs.map((run) => run[0]!.w ? (
        <div key={run[0]!.id} className="grid min-w-0 grid-cols-1 gap-x-6 sm:grid-cols-12">
          {run.map((b) => <div key={b.id} className={`min-w-0 ${(b.w && SPAN[b.w]) || "sm:col-span-12"}`}><BlockView b={b} urls={urls} /></div>)}
        </div>
      ) : <div key={run[0]!.id} className="trn-flow min-w-0">{run.map((b) => <BlockView key={b.id} b={b} urls={urls} />)}</div>)}
    </div>
  );
}
