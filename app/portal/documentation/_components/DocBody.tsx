"use client";
// Draws a portal page. Only the kinds listed here are drawn, so nothing saved in a page can run as code.
import type { ReactNode } from "react";
import FileImage from "@/components/FileImage";
import { safeHref, type Rich } from "@/lib/docs";
import { TONES, picturesIn, type Tone } from "@/lib/docs-markdown";
import { useUrls } from "./bits";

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

/** Where a page's picture loads from: one uploaded here, or one picked from Media. */
export const pictureSrc = (a: Record<string, unknown>, urls: Record<string, string>): string | null =>
  typeof a.path === "string" ? urls[a.path] ?? null : typeof a.media === "string" ? `/api/documentation/media/${encodeURIComponent(a.media)}` : null;

function draw(n: Rich, key: number, urls: Record<string, string>): ReactNode {
  const kids = (n.content ?? []).map((c, i) => draw(c, i, urls));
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
    case "picture": {
      const src = pictureSrc(n.attrs ?? {}, urls), alt = typeof n.attrs?.alt === "string" ? n.attrs.alt : "";
      return <figure key={key}>{src ? <FileImage src={src} alt={alt || "Picture"} loading="lazy" /> : <span className="block h-40 animate-pulse rounded-[10px] bg-[color:var(--t-chip)]" />}{alt && <figcaption>{alt}</figcaption>}</figure>;
    }
    default: return null;
  }
}

export function DocBody({ doc }: { doc: Rich }) {
  const urls = useUrls(picturesIn(doc).map((a) => (typeof a.path === "string" ? a.path : null)));
  return <div className="doc-prose">{(doc.content ?? []).map((n, i) => draw(n, i, urls))}</div>;
}
