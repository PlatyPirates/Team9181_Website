"use client";
// Writing a page: the words, pictures and labels. The page is only saved when Save is pressed, and until then
// a draft is kept on this device, so a closed tab doesn't lose it.
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { EditorContent, Node, NodeViewWrapper, ReactNodeViewRenderer, mergeAttributes, useEditor, useEditorState, type Editor, type NodeViewProps } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Placeholder } from "@tiptap/extensions";
import { DOC_BUCKET, docHref, type DocFull, type Photo, type Rich } from "@/lib/docs";
import { TONES } from "@/lib/docs-markdown";
import { uploadFile } from "@/lib/files-client";
import { errMsg, rpc } from "@/lib/inventory-client";
import { LabelForm, labelArgs, useUrls, type Labels } from "./bits";
import { TONE_CLS, pictureSrc, toneOf } from "./DocBody";
import { PhotoPick } from "./PhotoPick";
import { Page, useDocs } from "./shell";
import { btnCta, btnGhost, btnSmall, card, errorBox, inputCls, lbl } from "./ui";

// ---------------------------------------------------------------- the two kinds of block the editor doesn't come with
const Callout = Node.create({
  name: "callout", group: "block", content: "(paragraph | bulletList | orderedList)+", defining: true,
  addAttributes: () => ({ tone: { default: "note", parseHTML: (e: HTMLElement) => toneOf(e.dataset.tone), renderHTML: (a: Record<string, unknown>) => ({ "data-tone": a.tone, "data-label": TONES[toneOf(a.tone)], class: TONE_CLS[toneOf(a.tone)] }) } }),
  parseHTML: () => [{ tag: "div[data-tone]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes), 0],
});

function PictureView({ node, updateAttributes, deleteNode, editor }: NodeViewProps) {
  const a = node.attrs as Record<string, unknown>, urls = useUrls([typeof a.path === "string" ? a.path : null]), src = pictureSrc(a, urls);
  return (
    <NodeViewWrapper data-drag-handle="">
      <figure>
        {/* eslint-disable-next-line @next/next/no-img-element -- a private file with a link that changes every hour */}
        {src ? <img src={src} alt="" /> : <span className="block h-40 animate-pulse rounded-[10px] bg-[color:var(--t-chip)]" />}
        {editor.isEditable && <span className="mt-1.5 flex flex-wrap gap-2" contentEditable={false}>
          <input value={typeof a.alt === "string" ? a.alt : ""} onChange={(e) => updateAttributes({ alt: e.target.value.slice(0, 300) })} placeholder="Say what the picture shows" aria-label="Caption" className={`${inputCls} !w-auto min-w-0 flex-1 !py-1.5 text-sm`} />
          <button type="button" className={btnSmall} onClick={deleteNode}>Remove</button></span>}
      </figure>
    </NodeViewWrapper>
  );
}
const Picture = Node.create({
  name: "picture", group: "block", atom: true, draggable: true,
  addAttributes: () => ({ path: { default: null }, media: { default: null }, alt: { default: "" } }),
  // Pasted pictures are uploaded by the editor itself, so an <img> from another site is never kept.
  parseHTML: () => [], renderHTML: () => ["figure"], addNodeView: () => ReactNodeViewRenderer(PictureView),
});

/** Smaller, and without what the camera wrote into the file, such as where it was taken. */
async function shrink(file: Blob): Promise<Blob> {
  const img = await createImageBitmap(file).catch(() => { throw new Error("That picture can't be read. Try a JPEG or PNG."); });
  const k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  const x = c.getContext("2d")!;
  x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("That picture can't be read."))), "image/jpeg", 0.86));
}

function Toolbar({ editor, onFiles, onMedia, busy }: { editor: Editor; onFiles: (f: FileList) => void; onMedia: () => void; busy: boolean }) {
  const s = useEditorState({ editor, selector: ({ editor: e }) => ({
    bold: e.isActive("bold"), italic: e.isActive("italic"), code: e.isActive("code"), link: e.isActive("link"), h2: e.isActive("heading", { level: 2 }), h3: e.isActive("heading", { level: 3 }), bullet: e.isActive("bulletList"), ordered: e.isActive("orderedList"),
    quote: e.isActive("blockquote"), block: e.isActive("codeBlock"), tone: e.isActive("callout") ? toneOf(e.getAttributes("callout").tone) : null, href: (e.getAttributes("link").href as string | undefined) ?? "", undo: e.can().undo(), redo: e.can().redo(),
  }) });
  const [linking, setLinking] = useState<string | null>(null);
  const pick = useRef<HTMLInputElement>(null);
  const c = () => editor.chain().focus();
  const btn = (on: boolean, text: string, title: string, run: () => void, cls = "", off = false) => (
    <button type="button" title={title} aria-label={title} aria-pressed={on} disabled={off} onMouseDown={(e) => e.preventDefault()} onClick={run}
      className={`min-h-9 min-w-9 rounded-lg px-2 text-sm disabled:opacity-35 ${cls} ${on ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "text-[color:var(--p-text)] hover:bg-[color:var(--p-hint-bg)]"}`}>{text}</button>
  );
  const link = () => {
    const h = (linking ?? "").trim();
    if (!h) c().extendMarkRange("link").unsetLink().run();
    else {
      const href = /^(https?:|mailto:)/i.test(h) ? h : `https://${h}`;
      if (editor.state.selection.empty && !s.link) c().insertContent({ type: "text", text: h, marks: [{ type: "link", attrs: { href } }] }).run(); else c().extendMarkRange("link").setLink({ href }).run();
    }
    setLinking(null);
  };
  const tone = (t: string) => { if (t === s.tone || (!t && s.tone)) c().lift("callout").run(); else if (s.tone) c().updateAttributes("callout", { tone: t }).run(); else if (t) c().wrapIn("callout", { tone: t }).run(); };
  return (
    <div className="portal-surface sticky top-0 z-20 flex flex-wrap items-center gap-0.5 rounded-t-[14px] border-b border-[color:var(--t-line)] bg-[color:var(--p-surface)] px-2 py-1">
      {btn(s.h2, "Heading", "Heading", () => c().toggleHeading({ level: 2 }).run(), "font-bold")}
      {btn(s.h3, "Small", "Smaller heading", () => c().toggleHeading({ level: 3 }).run(), "text-xs font-bold")}
      {btn(s.bold, "B", "Bold", () => c().toggleBold().run(), "font-bold")}
      {btn(s.italic, "I", "Italic", () => c().toggleItalic().run(), "italic")}
      {btn(s.link, "Link", "Link", () => setLinking(linking == null ? s.href : null))}
      <span className="mx-0.5 h-5 w-px bg-[color:var(--t-line)]" aria-hidden />
      {btn(s.ordered, "1. Steps", "Numbered steps", () => c().toggleOrderedList().run())}
      {btn(s.bullet, "• List", "Bulleted list", () => c().toggleBulletList().run())}
      <select aria-label="Box" value={s.tone ?? ""} onChange={(e) => tone(e.target.value)} className={`h-9 rounded-lg border-0 px-1.5 text-sm ${s.tone ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "bg-transparent text-[color:var(--p-text)]"}`}><option value="">Box</option><option value="warning">Safety box</option><option value="tip">Tip box</option><option value="note">Note box</option></select>
      {btn(s.quote, "❝", "Quote", () => c().toggleBlockquote().run())}
      {btn(s.block, "</>", "Code", () => (editor.state.selection.empty || s.block ? c().toggleCodeBlock().run() : c().toggleCode().run()), "font-mono text-xs")}
      <span className="mx-0.5 h-5 w-px bg-[color:var(--t-line)]" aria-hidden />
      <button type="button" title="Add a picture from this device" disabled={busy} onMouseDown={(e) => e.preventDefault()} onClick={() => pick.current?.click()} className="min-h-9 min-w-9 rounded-lg px-2 text-sm text-[color:var(--p-text)] hover:bg-[color:var(--p-hint-bg)] disabled:opacity-35">{busy ? "Adding…" : "Picture"}</button>
      {btn(false, "From Media", "Add a team photo", onMedia)}
      <input ref={pick} type="file" accept="image/*" multiple hidden onChange={(e) => { if (e.target.files?.length) onFiles(e.target.files); e.target.value = ""; }} />
      <span className="ml-auto flex">{btn(false, "↶", "Undo", () => c().undo().run(), "", !s.undo)}{btn(false, "↷", "Redo", () => c().redo().run(), "", !s.redo)}</span>
      {linking != null && <span className="flex w-full gap-1.5 py-1"><input autoFocus value={linking} onChange={(e) => setLinking(e.target.value)} placeholder="https://…" aria-label="Link address" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); link(); } if (e.key === "Escape") setLinking(null); }} className={`${inputCls} min-w-0 flex-1 !py-1.5 text-sm`} /><button type="button" onClick={link} className={btnSmall}>{linking ? "Set link" : "Remove link"}</button></span>}
    </div>
  );
}

// ---------------------------------------------------------------- the page around it
interface Draft { id: string; base: number; title: string; summary: string; body: Rich; at: number }
const readDraft = (k: string): Draft | null => { try { const d = JSON.parse(localStorage.getItem(k) ?? "null") as Draft | null; return d && typeof d.id === "string" && d.body ? d : null; } catch { return null; } };

export interface Start { id: string; base: number; title: string; summary: string; body: Rich; labels: Labels; notice?: string }

export function PageEditor({ start, doc }: { start: Start; doc?: DocFull }) {
  const router = useRouter();
  const { reload } = useDocs();
  const key = `doc-draft-${doc?.id ?? "new"}`;
  const [id, setId] = useState(start.id), [title, setTitle] = useState(start.title), [summary, setSummary] = useState(start.summary), [labels, setLabels] = useState(start.labels);
  const [err, setErr] = useState<string | null>(null), [saving, setSaving] = useState(false), [adding, setAdding] = useState(false), [media, setMedia] = useState(false);
  const [old, setOld] = useState<Draft | null>(null);
  const body = useRef(start.body), dirty = useRef(!!start.notice), timer = useRef<ReturnType<typeof setTimeout> | null>(null), now = useRef({ id, title, summary });
  useEffect(() => { now.current = { id, title, summary }; }, [id, title, summary]);
  useEffect(() => { Promise.resolve().then(() => { const d = readDraft(key); if (d && (!doc || d.base === start.base) && (d.title || JSON.stringify(d.body).includes('"text"'))) setOld(d); }); }, [key, doc, start.base]);
  const keep = useCallback(() => {
    dirty.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { try { localStorage.setItem(key, JSON.stringify({ ...now.current, base: start.base, body: body.current, at: Date.now() } satisfies Draft)); } catch { /* storage is full or off */ } }, 800);
  }, [key, start.base]);
  useEffect(() => {
    const stop = (e: BeforeUnloadEvent) => { if (dirty.current) e.preventDefault(); };
    window.addEventListener("beforeunload", stop);
    return () => { window.removeEventListener("beforeunload", stop); if (timer.current) clearTimeout(timer.current); };
  }, []);

  const files = useRef<(f: FileList | File[]) => void>(() => undefined);
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({ heading: { levels: [2, 3] }, link: { openOnClick: false, autolink: true, defaultProtocol: "https", protocols: ["http", "https", "mailto"] } }),
      Placeholder.configure({ placeholder: "Write the steps, or paste them in…" }), Callout, Picture,
    ],
    content: start.body,
    onUpdate: ({ editor: e }) => { body.current = e.getJSON() as Rich; keep(); },
    editorProps: {
      attributes: { "aria-label": "Page", role: "textbox", "aria-multiline": "true" },
      handlePaste: (_v, e) => { const f = [...(e.clipboardData?.files ?? [])].filter((x) => x.type.startsWith("image/")); if (!f.length || e.clipboardData?.types.includes("text/html")) return false; files.current(f); return true; },
      handleDrop: (_v, e, _s, moved) => { const f = [...(e.dataTransfer?.files ?? [])].filter((x) => x.type.startsWith("image/")); if (moved || !f.length) return false; e.preventDefault(); files.current(f); return true; },
    },
  });
  useEffect(() => {
    files.current = async (list) => {
      if (!editor) return;
      setAdding(true); setErr(null);
      try {
        for (const f of [...list].slice(0, 20)) {
          const path = `pages/${id}/${crypto.randomUUID()}.jpg`, { error } = await uploadFile(DOC_BUCKET, path, await shrink(f), { contentType: "image/jpeg" });
          if (error) throw new Error(`The picture couldn't be added: ${error.message}`);
          editor.chain().focus().insertContent([{ type: "picture", attrs: { path, alt: "" } }, { type: "paragraph" }]).run();
        }
      } catch (e) { setErr(errMsg(e)); } finally { setAdding(false); }
    };
  }, [editor, id]);

  const save = async () => {
    if (!title.trim()) { setErr("Give the page a title."); return; }
    if (!doc && !labels.topics.length) { setErr("Pick at least one topic, so people can find it."); return; }
    setSaving(true); setErr(null);
    try {
      const r = await rpc<{ code: string }>("doc_page_save", { p: { id, base: start.base, title, summary, body: body.current, labels: labelArgs(labels) } });
      dirty.current = false;
      if (timer.current) clearTimeout(timer.current);
      localStorage.removeItem(key);
      reload();
      router.push(docHref(r.code));
    } catch (e) { setErr(errMsg(e)); setSaving(false); }
  };
  const drop = () => { localStorage.removeItem(key); setOld(null); };
  const restore = (d: Draft) => { setId(d.id); setTitle(d.title); setSummary(d.summary); body.current = d.body; editor?.commands.setContent(d.body); setOld(null); dirty.current = true; };

  return (
    <Page title={doc ? "Edit page" : "Write a page"} over={doc?.title}>
      {start.notice && <p role="status" className="!mb-3 rounded-xl bg-[color:var(--t-note)] px-4 py-3 text-sm text-[color:var(--p-text)]">{start.notice}</p>}
      {old && <div className={`${card} mb-4 flex flex-wrap items-center gap-3 p-3.5 text-sm`}><span className="min-w-0 flex-1">You have writing on this device that wasn&apos;t saved{old.title ? `: “${old.title}”` : ""}, from {new Date(old.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}.</span><button type="button" className={btnCta} onClick={() => restore(old)}>Bring it back</button><button type="button" className={btnGhost} onClick={drop}>Throw it away</button></div>}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
        <div className="min-w-0 space-y-4">
          <div><label htmlFor="doc-title" className={`${lbl} mb-1 block`}>Title</label><input id="doc-title" value={title} maxLength={200} onChange={(e) => { setTitle(e.target.value); keep(); }} placeholder="Zero the swerve modules" className={`${inputCls} rounded-xl! py-3! font-display text-xl! font-bold`} /></div>
          <div><label htmlFor="doc-sum" className={`${lbl} mb-1 block`}>In one sentence</label><input id="doc-sum" value={summary} maxLength={300} onChange={(e) => { setSummary(e.target.value); keep(); }} placeholder="When you need this, and how long it takes" className={inputCls} /></div>
          <div className={`${card}`}>{editor ? <Toolbar editor={editor} busy={adding} onFiles={(f) => files.current(f)} onMedia={() => setMedia(true)} /> : <div className="h-11" />}<EditorContent editor={editor} className="doc-prose px-4 py-4 sm:px-6" /></div>
        </div>
        <div className="min-w-0"><div className={`${card} p-4`}><LabelForm value={labels} onChange={(l) => { setLabels(l); setErr(null); dirty.current = true; }} start={false} /></div></div>
      </div>
      <div className="sticky bottom-[72px] z-10 mt-4 flex flex-wrap items-center gap-3 md:bottom-3">
        <button type="button" onClick={save} disabled={saving || adding} className={`${btnCta} px-6! py-3! shadow-lg`}>{saving ? "Saving…" : "Save page"}</button>
        <button type="button" onClick={() => { dirty.current = false; router.back(); }} className={`${btnGhost} py-3! shadow-lg`}>Cancel</button>
        {err && <p role="alert" className={`${errorBox} !m-0 min-w-0 flex-1 bg-[color:var(--p-surface)]!`}>{err}</p>}
      </div>
      {media && <PhotoPick onClose={() => setMedia(false)} onPick={(p: Photo) => { editor?.chain().focus().insertContent([{ type: "picture", attrs: { media: p.id, alt: p.title === p.name?.replace(/\.\w+$/, "") ? "" : p.title } }, { type: "paragraph" }]).run(); setMedia(false); }} />}
    </Page>
  );
}
