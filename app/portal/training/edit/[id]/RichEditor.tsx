"use client";
import { useState } from "react";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Placeholder } from "@tiptap/extensions";
import type { RichNode } from "@/lib/training";

/**
 * Rich text for Text and Callout blocks. Only paragraphs, lists, quotes and the
 * marks below are allowed; the server's cleanDraft() enforces the same list.
 */
export default function RichEditor({ value, onChange, placeholder, readOnly }: {
  value: RichNode;
  onChange: (doc: RichNode) => void;
  placeholder?: string;
  readOnly?: boolean;
}) {
  const editor = useEditor({
    immediatelyRender: false,
    editable: !readOnly,
    extensions: [
      StarterKit.configure({
        heading: false, codeBlock: false, horizontalRule: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: "https", protocols: ["http", "https", "mailto"] },
      }),
      Placeholder.configure({ placeholder: placeholder ?? "Write something…" }),
    ],
    content: value,
    onUpdate: ({ editor }) => onChange(editor.getJSON() as RichNode),
  });
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => e ? {
      bold: e.isActive("bold"), italic: e.isActive("italic"), underline: e.isActive("underline"), strike: e.isActive("strike"),
      code: e.isActive("code"), link: e.isActive("link"), bullet: e.isActive("bulletList"), ordered: e.isActive("orderedList"),
      quote: e.isActive("blockquote"), href: (e.getAttributes("link").href as string | undefined) ?? "",
    } : null,
  });
  const s = state ?? { bold: false, italic: false, underline: false, strike: false, code: false, link: false, bullet: false, ordered: false, quote: false, href: "" };
  const [linking, setLinking] = useState<string | null>(null);

  if (!editor) return <div className="trn-prose min-h-[2.5em] rounded border border-[color:var(--p-border)] p-2" />;
  const c = () => editor.chain().focus();
  const btn = (on: boolean, label: string, title: string, run: () => void, cls = "") => (
    <button type="button" title={title} aria-label={title} aria-pressed={on} onMouseDown={(e) => e.preventDefault()} onClick={run}
      className={`min-w-7 rounded px-1.5 py-0.5 text-sm ${cls} ${on ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "text-[color:var(--p-text)] hover:bg-[color:var(--p-hint-bg)]"}`}>
      {label}
    </button>
  );
  const applyLink = () => {
    const href = (linking ?? "").trim();
    if (!href) c().extendMarkRange("link").unsetLink().run();
    else c().extendMarkRange("link").setLink({ href: /^(https?:|mailto:)/i.test(href) ? href : `https://${href}` }).run();
    setLinking(null);
  };

  return (
    <div className="rounded border border-[color:var(--p-border)] bg-[color:var(--p-input-bg)] focus-within:border-[color:var(--p-border-strong)]">
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-0.5 border-b border-[color:var(--p-border)] px-1 py-0.5">
          {btn(s.bold, "B", "Bold", () => c().toggleBold().run(), "font-bold")}
          {btn(s.italic, "I", "Italic", () => c().toggleItalic().run(), "italic")}
          {btn(s.underline, "U", "Underline", () => c().toggleUnderline().run(), "underline")}
          {btn(s.strike, "S", "Strikethrough", () => c().toggleStrike().run(), "line-through")}
          {btn(s.code, "</>", "Inline code", () => c().toggleCode().run(), "font-mono text-xs")}
          {btn(s.link, "Link", "Link", () => setLinking(s.href || ""))}
          <span className="mx-1 h-4 w-px bg-[color:var(--p-border)]" aria-hidden />
          {btn(s.bullet, "• List", "Bulleted list", () => c().toggleBulletList().run())}
          {btn(s.ordered, "1. List", "Numbered list", () => c().toggleOrderedList().run())}
          {btn(s.quote, "❝", "Quote", () => c().toggleBlockquote().run())}
          {linking != null && (
            <span className="ml-1 flex flex-1 items-center gap-1">
              <input autoFocus value={linking} onChange={(e) => setLinking(e.target.value)} placeholder="https://…"
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applyLink(); } if (e.key === "Escape") setLinking(null); }}
                className="min-w-[160px] flex-1 rounded border border-[color:var(--p-border)] bg-[color:var(--p-surface)] px-1.5 py-0.5 text-sm text-[color:var(--p-text)]" />
              <button type="button" onClick={applyLink} className="rounded px-1.5 py-0.5 text-xs font-semibold text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)]">{linking ? "Set" : "Remove"}</button>
            </span>
          )}
        </div>
      )}
      <EditorContent editor={editor} className="trn-prose px-3 py-1" />
    </div>
  );
}
