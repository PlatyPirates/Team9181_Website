// Renders editor JSON (Tiptap/ProseMirror) as React elements. Only the nodes and
// marks lib/training.ts cleanRich() keeps are drawn, so no HTML is ever injected.
import type { ReactNode } from "react";
import type { RichNode } from "@/lib/training";

function marked(text: ReactNode, marks: RichNode["marks"], key: string | number): ReactNode {
  let out = text;
  for (const m of marks ?? []) {
    if (m.type === "bold") out = <strong>{out}</strong>;
    else if (m.type === "italic") out = <em>{out}</em>;
    else if (m.type === "underline") out = <u>{out}</u>;
    else if (m.type === "strike") out = <s>{out}</s>;
    else if (m.type === "code") out = <code className="trn-inline-code">{out}</code>;
    else if (m.type === "link" && typeof m.attrs?.href === "string") {
      const href = m.attrs.href;
      if (/^(https?:|mailto:)/i.test(href)) out = <a href={href} target="_blank" rel="noopener noreferrer nofollow">{out}</a>;
    }
  }
  return <span key={key}>{out}</span>;
}

function node(n: RichNode, key: string | number): ReactNode {
  const kids = (n.content ?? []).map((c, i) => node(c, i));
  switch (n.type) {
    case "doc": return <>{kids}</>;
    case "paragraph": return <p key={key}>{kids.length ? kids : <br />}</p>;
    case "text": return marked(n.text ?? "", n.marks, key);
    case "hardBreak": return <br key={key} />;
    case "bulletList": return <ul key={key}>{kids}</ul>;
    case "orderedList": return <ol key={key} start={typeof n.attrs?.start === "number" ? n.attrs.start : undefined}>{kids}</ol>;
    case "listItem": return <li key={key}>{kids}</li>;
    case "blockquote": return <blockquote key={key}>{kids}</blockquote>;
    default: return null;
  }
}

export default function RichText({ doc, className = "" }: { doc: RichNode; className?: string }) {
  return <div className={`trn-prose ${className}`}>{node(doc, 0)}</div>;
}
