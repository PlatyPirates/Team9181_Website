// Draws the words of a portal page, for the portal and for the public season pages. Only the kinds listed here are drawn,
// so nothing saved in a page can run as code.
import type { CSSProperties, ReactNode } from "react";
import { safeHref, type Rich } from "@/lib/docs";
import { TONES, type Tone } from "@/lib/docs-markdown";
import { cellShare, layDir, pictureBox } from "@/lib/page-layout";

/** Draws one photo or video, or gives null to leave it out. */
type Picture = (attrs: Record<string, unknown>, alt: string) => ReactNode;
/** Where a link in the text goes, or null to show only its words. */
type Link = (href: unknown) => string | null;

export const toneOf = (t: unknown): Tone => (typeof t === "string" && t in TONES ? (t as Tone) : "note");
export const TONE_CLS: Record<Tone, string> = { note: "doc-call doc-call-note", tip: "doc-call doc-call-tip", warning: "doc-call doc-call-warning" };

function marked(n: Rich, key: number, link: Link): ReactNode {
  let out: ReactNode = n.text ?? "";
  for (const m of n.marks ?? []) {
    if (m.type === "bold") out = <strong>{out}</strong>;
    else if (m.type === "italic") out = <em>{out}</em>;
    else if (m.type === "underline") out = <u>{out}</u>;
    else if (m.type === "strike") out = <s>{out}</s>;
    else if (m.type === "code") out = <code>{out}</code>;
    else if (m.type === "link") {
      const href = link(m.attrs?.href);
      if (href) out = href.startsWith("/") ? <a href={href}>{out}</a> : <a href={href} target="_blank" rel="noopener noreferrer nofollow">{out}</a>;
    }
  }
  return <span key={key}>{out}</span>;
}

const blank = (n: Rich | undefined) => n?.type === "paragraph" && !n.content?.length;

function draw(n: Rich, key: number, picture: Picture, link: Link): ReactNode {
  const kids = (n.content ?? []).map((c, i) => draw(c, i, picture, link));
  switch (n.type) {
    case "text": return marked(n, key, link);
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
      const a = n.attrs ?? {}, alt = typeof a.alt === "string" ? a.alt : "", inside = picture(a, alt);
      if (!inside) return null;
      const { size, side } = pictureBox(a);
      return <figure key={key} data-pic="" data-side={side ?? ""} data-sized={size ? "1" : ""} style={{ "--w": size ? `${size}%` : "auto" } as CSSProperties}>{inside}{alt && <figcaption>{alt}</figcaption>}</figure>;
    }
    default: return null;
  }
}

/** A page's words, inside .doc-prose. */
export function DocWords({ doc, picture, link = safeHref }: { doc: Rich; picture: Picture; link?: Link }) {
  return <>{(doc.content ?? []).map((n, i) => draw(n, i, picture, link))}</>;
}
