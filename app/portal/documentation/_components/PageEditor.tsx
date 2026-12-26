"use client";
// Writing a page: the words, pictures and labels. The page is only saved when Save is pressed, and until then
// a draft is kept on this device, so a closed tab doesn't lose it.
import { useRouter } from "next/navigation";
import { putFile } from "@/lib/drive-upload";
import { useCallback, useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { EditorContent, Node, NodeViewWrapper, ReactNodeViewRenderer, mergeAttributes, useEditor, useEditorState, type Editor, type NodeViewProps } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Placeholder } from "@tiptap/extensions";
import { docHref, youtube, type DocFull, type Photo, type Rich } from "@/lib/docs";
import { TONES } from "@/lib/docs-markdown";
import { MAX_LAYERS, PIC_SIDES, PIC_SIZES, pictureBox } from "@/lib/page-layout";
import LayoutPick from "@/components/portal/LayoutPick";
import { errMsg, rpc } from "@/lib/inventory-client";
import { Cell, Layout, addCell, cellInfo, moveLayout, putLayout, removeCell, setShare, unpackLayout } from "./layout-nodes";
import { LabelForm, labelArgs, useUrls, type Labels } from "./bits";
import { finishPageFile, setPagePlace, startPageFile } from "../actions";
import { TONE_CLS, toneOf } from "@/components/docs/DocWords";
import { Video, pictureSrc } from "./DocBody";
import { PhotoPick } from "./PhotoPick";
import { PlacePick, type Place } from "./PlacePick";
import { Page, useDocs } from "./shell";
import { btnCta, btnGhost, btnSmall, card, errorBox, inputCls, lbl } from "./ui";

// ---------------------------------------------------------------- the two kinds of block the editor doesn't come with
const Callout = Node.create({
  name: "callout", group: "block", content: "(paragraph | bulletList | orderedList)+", defining: true,
  addAttributes: () => ({ tone: { default: "note", parseHTML: (e: HTMLElement) => toneOf(e.dataset.tone), renderHTML: (a: Record<string, unknown>) => ({ "data-tone": a.tone, "data-label": TONES[toneOf(a.tone)], class: TONE_CLS[toneOf(a.tone)] }) } }),
  parseHTML: () => [{ tag: "div[data-tone]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes), 0],
});

const GAP = 20; // Space between a photo and the words beside it, the same as 1.25rem in globals.css.

function PictureView({ node, updateAttributes, deleteNode, editor, selected, getPos }: NodeViewProps) {
  const a = node.attrs as Record<string, unknown>, urls = useUrls([typeof a.path === "string" ? a.path : null]), src = pictureSrc(a, urls);
  const { size, side } = pictureBox(a), beside = side === "left" || side === "right", box = useRef<HTMLDivElement>(null);
  // Changes only these two, so the photo stays selected and its buttons stay open.
  const put = (next: { size: number | null; side: string | null }) => {
    const pos = getPos();
    if (pos !== undefined) editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, "size", next.size).setNodeAttribute(pos, "side", next.side));
  };
  // At full width there's no room for words beside it, so it becomes half.
  const toSide = (s: string) => put(s === side ? { size, side: null } : { size: s !== "center" && (!size || size > 80) ? 50 : size, side: s });
  const move = (up: boolean) => {
    const pos = getPos();
    if (pos === undefined) return;
    const { doc, tr } = editor.state, other = up ? doc.resolve(pos).nodeBefore : doc.resolve(pos + node.nodeSize).nodeAfter;
    if (!other) return;
    const to = up ? pos - other.nodeSize : pos + other.nodeSize;
    editor.view.dispatch(tr.delete(pos, pos + node.nodeSize).insert(to, node));
    editor.chain().setNodeSelection(to).scrollIntoView().run();
  };
  const resize = (e: PointerEvent<HTMLSpanElement>) => {
    const grip = e.currentTarget, outer = grip.closest<HTMLElement>("[data-pic]"), page = outer?.parentElement;
    if (e.button || !outer || !page || !box.current) return;
    e.preventDefault(); e.stopPropagation(); grip.setPointerCapture(e.pointerId);
    const css = getComputedStyle(page), room = page.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight), from = box.current.getBoundingClientRect().width + (beside ? GAP : 0), x0 = e.clientX;
    let now: number | null = null;
    const drag = (m: globalThis.PointerEvent) => {
      const px = from + (m.clientX - x0) * (side === "right" ? -1 : side === "center" ? 2 : 1), pct = Math.min(100, Math.max(15, Math.round((px / room) * 100)));
      now = PIC_SIZES.find(([s]) => Math.abs(s - pct) <= 2)?.[0] ?? pct;
      outer.dataset.sized = "1"; outer.style.setProperty("--w", `${now}%`);
    };
    const end = (u: globalThis.PointerEvent) => {
      grip.removeEventListener("pointermove", drag); grip.removeEventListener("pointerup", end); grip.removeEventListener("pointercancel", end);
      if (u.type === "pointerup" && now) put({ size: now, side });
      else { outer.dataset.sized = size ? "1" : ""; outer.style.setProperty("--w", size ? `${size}%` : "auto"); }
    };
    grip.addEventListener("pointermove", drag); grip.addEventListener("pointerup", end); grip.addEventListener("pointercancel", end);
  };
  const pick = (on: boolean, text: string, run: () => void, name = text) => <button key={name} type="button" aria-pressed={on} aria-label={name} title={name} onClick={run}
    className={`min-h-9 min-w-9 rounded-lg px-2 text-[13px] ${on ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "text-[color:var(--p-text)] hover:bg-[color:var(--p-hint-bg)]"}`}>{text}</button>;
  return (
    <NodeViewWrapper data-drag-handle="" className="relative">
      <figure>
        <div ref={box} className={`doc-pic-box ${a.video ? "w-full max-w-3xl" : ""}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- served by our own route, sized already */}
          {a.video ? <Video a={a} /> : src ? <img src={src} alt="" /> : <span className="block h-40 animate-pulse rounded-[10px] bg-[color:var(--t-chip)]" />}
          {editor.isEditable && <span aria-hidden title="Drag to resize" data-grip="" contentEditable={false} onPointerDown={resize} onMouseDown={(e) => e.preventDefault()}
            className={`absolute -bottom-2 hidden size-6 touch-none rounded-full border-2 border-white bg-[color:var(--p-accent)] shadow sm:block ${side === "right" ? "-left-2 cursor-nesw-resize" : "-right-2 cursor-nwse-resize"}`} />}
        </div>
        {editor.isEditable && <span className="mt-2.5 flex flex-wrap gap-2" contentEditable={false}>
          <input value={typeof a.alt === "string" ? a.alt : ""} onChange={(e) => updateAttributes({ alt: e.target.value.slice(0, 300) })} placeholder={a.video ? "Say what the video shows" : "Say what the picture shows"} aria-label="Caption" className={`${inputCls} !w-auto min-w-0 flex-[1_1_9rem] !py-1.5 text-sm`} />
          <button type="button" aria-expanded={selected} className={btnSmall} onClick={() => { const pos = getPos(); if (pos !== undefined) editor.commands.setNodeSelection(pos); }}>Size and place</button></span>}
      </figure>
      {editor.isEditable && selected && <div contentEditable={false} role="group" aria-label="Size and place" ref={fit}
        className={`absolute top-full z-20 mt-1.5 flex w-max max-w-[calc(100vw-4rem)] flex-wrap items-center gap-1 rounded-xl border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] p-1.5 shadow-lg ${side === "right" ? "right-0" : side === "center" ? "left-1/2 -translate-x-1/2" : "left-0"}`}>
        {PIC_SIZES.map(([s, name]) => pick(size === s, name, () => put({ size: size === s && !beside ? null : s, side: s === 100 && beside ? null : side })))}
        <span aria-hidden className="mx-0.5 h-6 border-l border-[color:var(--p-border-strong)]" />
        {PIC_SIDES.map(([s, name]) => pick(side === s, name, () => toSide(s)))}
        <span aria-hidden className="mx-0.5 h-6 border-l border-[color:var(--p-border-strong)]" />
        {pick(false, "↑", () => move(true), "Move up")}{pick(false, "↓", () => move(false), "Move down")}{pick(false, "Remove", deleteNode)}
        <span className="w-full px-1.5 pb-0.5 text-xs text-[color:var(--t-muted)] sm:hidden">On phones, Small shows a little bigger and words go below.</span>
      </div>}
    </NodeViewWrapper>
  );
}
const Picture = Node.create({
  name: "picture", group: "block", atom: true, draggable: true,
  addAttributes: () => ({ file: { default: null }, video: { default: false }, link: { default: null }, path: { default: null }, media: { default: null }, alt: { default: "" }, size: { default: null }, side: { default: null } }),
  // Pasted pictures are uploaded by the editor itself, so an <img> from another site is never kept.
  parseHTML: () => [], renderHTML: () => ["figure"], addNodeView: () => ReactNodeViewRenderer(PictureView, {
    attrs: ({ node }) => { const { size, side } = pictureBox(node.attrs); return { "data-pic": "", "data-side": side ?? "", "data-sized": size ? "1" : "", style: `--w:${size ? `${size}%` : "auto"}` }; },
  }),
});

/** Keeps a photo's buttons inside the page, also in a narrow section near its edge. */
function fit(el: HTMLDivElement | null) {
  const page = el?.closest(".ProseMirror")?.getBoundingClientRect();
  if (!el || !page) return;
  el.style.transform = "";
  const r = el.getBoundingClientRect(), dx = r.right > page.right ? Math.max(page.right - r.right, page.left - r.left) : Math.max(0, page.left - r.left);
  if (dx) el.style.transform = `translateX(${dx}px)`;
}

/** Smaller, and without what the camera wrote into the file, such as where it was taken. */
async function shrink(file: Blob): Promise<Blob> {
  const img = await createImageBitmap(file).catch(() => { throw new Error("That picture can't be read. Try a JPEG or PNG."); });
  const k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  const x = c.getContext("2d")!;
  x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("That picture can't be read."))), "image/jpeg", 0.86));
}

/** Puts a photo or video in after what's selected, so a selected one isn't replaced. In a section of a layout, it fills the section. */
const addPicture = (e: Editor | null, attrs: Record<string, unknown>, at = e?.state.selection.to ?? 0) => e?.chain().focus().insertContentAt(at, [{ type: "picture", attrs: { alt: "", ...(cellInfo(e.state, at) ? { size: 100 } : {}), ...attrs } }, { type: "paragraph" }]).run();
const addYoutube = (e: Editor, link: string) => addPicture(e, { link, video: true });
const wordsPicked = (e: Editor) => !e.state.selection.empty && !("node" in e.state.selection);

function Toolbar({ editor, pick, onFiles, onMedia, busy }: { editor: Editor; pick: RefObject<HTMLInputElement | null>; onFiles: (f: FileList) => void; onMedia: () => void; /** How far an upload is, or null. */ busy: string | null }) {
  const s = useEditorState({ editor, selector: ({ editor: e }) => ({
    bold: e.isActive("bold"), italic: e.isActive("italic"), code: e.isActive("code"), link: e.isActive("link"), h2: e.isActive("heading", { level: 2 }), h3: e.isActive("heading", { level: 3 }), bullet: e.isActive("bulletList"), ordered: e.isActive("orderedList"),
    quote: e.isActive("blockquote"), block: e.isActive("codeBlock"), tone: e.isActive("callout") ? toneOf(e.getAttributes("callout").tone) : null, href: (e.getAttributes("link").href as string | undefined) ?? "", undo: e.can().undo(), redo: e.can().redo(),
    cell: cellInfo(e.state),
  }) });
  const [linking, setLinking] = useState<string | null>(null);
  const [laying, setLaying] = useState(false);
  const c = () => editor.chain().focus();
  const btn = (on: boolean, text: string, title: string, run: () => void, cls = "", off = false) => (
    <button type="button" title={title} aria-label={title} aria-pressed={on} disabled={off} onMouseDown={(e) => e.preventDefault()} onClick={run}
      className={`min-h-9 min-w-9 rounded-lg px-2 text-sm disabled:opacity-35 ${cls} ${on ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "text-[color:var(--p-text)] hover:bg-[color:var(--p-hint-bg)]"}`}>{text}</button>
  );
  const link = () => {
    const h = (linking ?? "").trim();
    if (h && !s.link && !wordsPicked(editor) && youtube(h)) { addYoutube(editor, h); setLinking(null); return; }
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
      <button type="button" title="Add photos or videos from this device" disabled={!!busy} onMouseDown={(e) => e.preventDefault()} onClick={() => pick.current?.click()} className="min-h-9 min-w-9 rounded-lg px-2 text-sm text-[color:var(--p-text)] hover:bg-[color:var(--p-hint-bg)] disabled:opacity-35">{busy ?? "Photo or video"}</button>
      {btn(false, "YouTube", "Add a YouTube video", () => setLinking(linking == null ? "" : null))}
      {btn(false, "From Media", "Add a team photo or video", onMedia)}
      {btn(laying, "Layout", s.cell ? "Split this section" : "Add columns, rows or a grid", () => setLaying(!laying), "", !!s.cell && !s.cell.room)}
      <input ref={pick} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { if (e.target.files?.length) onFiles(e.target.files); e.target.value = ""; }} />
      <span className="ml-auto flex">{btn(false, "↶", "Undo", () => c().undo().run(), "", !s.undo)}{btn(false, "↷", "Redo", () => c().redo().run(), "", !s.redo)}</span>
      {linking != null && <span className="flex w-full gap-1.5 py-1"><input autoFocus value={linking} onChange={(e) => setLinking(e.target.value)} placeholder="https://… (a YouTube link adds the video)" aria-label="Link address" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); link(); } if (e.key === "Escape") setLinking(null); }} className={`${inputCls} min-w-0 flex-1 !py-1.5 text-sm`} /><button type="button" onClick={link} className={btnSmall}>{linking ? "Set link" : "Remove link"}</button></span>}
      {s.cell && <span role="group" aria-label="Section" className="flex w-full flex-wrap items-center gap-0.5 border-t border-[color:var(--t-line)] pt-1 text-[13px]">
        <span className="px-2 text-[color:var(--t-muted)]">Section {s.cell.at + 1} of {s.cell.of}</span>
        {btn(laying, "Split", "Split this section", () => setLaying(!laying), "", !s.cell.room)}
        {btn(false, "+ Section", "Add a section after this one", () => addCell(editor), "", !s.cell.canAdd)}
        {s.cell.dir === "row" && <>{btn(false, "Wider", "Make this section wider", () => setShare(editor, 1), "", s.cell.g >= 6)}{btn(false, "Narrower", "Make this section narrower", () => setShare(editor, -1), "", s.cell.g <= 1)}</>}
        {btn(false, "Delete section", "Delete this section and what's in it", () => removeCell(editor))}
        <span className="mx-0.5 h-5 w-px bg-[color:var(--t-line)]" aria-hidden />
        {btn(false, "↑", "Move this layout up", () => moveLayout(editor, true))}{btn(false, "↓", "Move this layout down", () => moveLayout(editor, false))}
        {btn(false, "Take apart", "Remove this layout and keep what's in it", () => unpackLayout(editor))}
      </span>}
      {laying && (!s.cell || s.cell.room > 0) && <div className="absolute inset-x-2 top-full z-30 mt-1"><LayoutPick title={s.cell ? "Split this section" : "Pick a structure"} room={s.cell?.room ?? MAX_LAYERS} onClose={() => setLaying(false)} onPick={(x) => { putLayout(editor, x); setLaying(false); }} /></div>}
    </div>
  );
}

// ---------------------------------------------------------------- the page around it
interface Draft { id: string; base: number; title: string; summary: string; body: Rich; at: number }
const readDraft = (k: string): Draft | null => { try { const d = JSON.parse(localStorage.getItem(k) ?? "null") as Draft | null; return d && typeof d.id === "string" && d.body ? d : null; } catch { return null; } };

export interface Start { id: string; base: number; title: string; summary: string; body: Rich; labels: Labels; notice?: string; /** The ask on the Wanted list this page answers. */ want?: string }

export function PageEditor({ start, doc }: { start: Start; doc?: DocFull }) {
  const router = useRouter();
  const { reload } = useDocs();
  const key = `doc-draft-${doc?.id ?? "new"}`;
  const [id, setId] = useState(start.id), [title, setTitle] = useState(start.title), [summary, setSummary] = useState(start.summary), [labels, setLabels] = useState(start.labels);
  const [err, setErr] = useState<string | null>(null), [saving, setSaving] = useState(false), [adding, setAdding] = useState<string | null>(null), [media, setMedia] = useState(false);
  const [old, setOld] = useState<Draft | null>(null), [place, setPlace] = useState<Place | undefined>(undefined);
  // Counts up when the page was saved but its folder wasn't, so saving again starts from the right version.
  const [saved, setSaved] = useState<{ code: string; version: number } | null>(null);
  const body = useRef(start.body), dirty = useRef(!!start.notice), timer = useRef<ReturnType<typeof setTimeout> | null>(null), now = useRef({ id, title, summary }), open = useRef(true);
  useEffect(() => { now.current = { id, title, summary }; }, [id, title, summary]);
  // A page only some people may see keeps its files in the private folder.
  useEffect(() => { open.current = (labels.audience ?? "everyone") === "everyone"; }, [labels.audience]);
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
  const pasteAt = useRef<Editor | null>(null), pick = useRef<HTMLInputElement>(null);
  const editor = useEditor({
    onCreate: ({ editor: e }) => { pasteAt.current = e; },
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({ heading: { levels: [2, 3] }, link: { openOnClick: false, autolink: true, defaultProtocol: "https", protocols: ["http", "https", "mailto"] } }),
      Placeholder.configure({ placeholder: start.labels.type === "notebook" ? "What was the problem? What did you try? What happened?" : "Write the steps, or paste them in…" }), Callout, Picture, Layout, Cell,
    ],
    content: start.body,
    onUpdate: ({ editor: e }) => { body.current = e.getJSON() as Rich; keep(); },
    editorProps: {
      attributes: { "aria-label": "Page", role: "textbox", "aria-multiline": "true" },
      handlePaste: (_v, e) => {
        // A YouTube link pasted by itself becomes the video. Pasted over words, it stays a link.
        const url = e.clipboardData?.getData("text/plain").trim() ?? "";
        if (pasteAt.current && !wordsPicked(pasteAt.current) && !/\s/.test(url) && youtube(url)) { addYoutube(pasteAt.current, url); return true; }
        const f = [...(e.clipboardData?.files ?? [])].filter((x) => /^(image|video)\//.test(x.type)); if (!f.length || e.clipboardData?.types.includes("text/html")) return false; files.current(f); return true;
      },
      handleDrop: (_v, e, _s, moved) => { const f = [...(e.dataTransfer?.files ?? [])].filter((x) => /^(image|video)\//.test(x.type)); if (moved || !f.length) return false; e.preventDefault(); files.current(f); return true; },
    },
  });
  useEffect(() => {
    files.current = async (list) => {
      if (!editor) return;
      setAdding("Adding…"); setErr(null);
      // The files go where the cursor is now, even if someone keeps writing while they upload.
      let at = editor.state.selection.to;
      const follow = ({ transaction }: { transaction: { mapping: { map: (n: number) => number } } }) => { at = transaction.mapping.map(at); };
      editor.on("transaction", follow);
      try {
        const all = [...list].slice(0, 20);
        for (const [i, f] of all.entries()) {
          const video = f.type.startsWith("video/"), pub = open.current, part = all.length > 1 ? `${i + 1} of ${all.length}, ` : "";
          const send = video ? f : new File([await shrink(f)], `${f.name.replace(/\.\w+$/, "") || "photo"}.jpg`, { type: "image/jpeg" });
          const s = await startPageFile(id, send.name, send.type, send.size, pub);
          if (!s.url) throw new Error(s.error ?? "The upload couldn't start.");
          const x = await finishPageFile(id, await putFile(s.url, send, (n) => setAdding(`Adding ${part}${n}%`)), pub);
          if (!x.id) throw new Error(x.error ?? "The upload didn't finish.");
          addPicture(editor, { file: x.id, video }, at);
          at = editor.state.selection.to;
        }
      } catch (e) { setErr(errMsg(e)); } finally { editor.off("transaction", follow); setAdding(null); }
    };
  }, [editor, id]);
  // The buttons in an empty section of a layout.
  useEffect(() => {
    const dom = editor?.view.dom, ask = (e: Event) => { if ((e as CustomEvent<string>).detail === "file") pick.current?.click(); else setMedia(true); };
    dom?.addEventListener("cell-add", ask);
    return () => dom?.removeEventListener("cell-add", ask);
  }, [editor]);

  const save = async () => {
    if (!title.trim()) { setErr("Give the page a title."); return; }
    if (!doc && !labels.topics.length) { setErr("Pick at least one topic, so people can find it."); return; }
    setSaving(true); setErr(null);
    try {
      const r = await rpc<{ code: string; version: number }>("doc_page_save", { p: { id, base: saved?.version ?? start.base, title, summary, body: body.current, labels: labelArgs(labels) } });
      dirty.current = false;
      if (place !== undefined) {
        const x = await setPagePlace(id, place);
        if (x.error) { setSaved(r); setErr(`The page is saved, but its Drive folder isn't: ${x.error}`); setSaving(false); return; }
      }
      // The page is saved either way. If this fails, the ask just stays on the Wanted list.
      if (start.want) await rpc("doc_want_done", { p_id: start.want, p_item: id }).catch(() => undefined);
      if (timer.current) clearTimeout(timer.current);
      localStorage.removeItem(key);
      reload();
      router.push(docHref(r.code));
    } catch (e) { setErr(errMsg(e)); setSaving(false); }
  };
  const drop = () => { localStorage.removeItem(key); setOld(null); };
  const restore = (d: Draft) => { setId(d.id); setTitle(d.title); setSummary(d.summary); body.current = d.body; editor?.commands.setContent(d.body); setOld(null); dirty.current = true; };

  return (
    <Page title={doc ? "Edit page" : start.labels.type === "notebook" ? "Notebook entry" : "Write a page"} over={doc?.title}>
      {start.notice && <p role="status" className="!mb-3 rounded-xl bg-[color:var(--t-note)] px-4 py-3 text-sm text-[color:var(--p-text)]">{start.notice}</p>}
      {old && <div className={`${card} mb-4 flex flex-wrap items-center gap-3 p-3.5 text-sm`}><span className="min-w-0 flex-1">You have writing on this device that wasn&apos;t saved{old.title ? `: “${old.title}”` : ""}, from {new Date(old.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}.</span><button type="button" className={btnCta} onClick={() => restore(old)}>Bring it back</button><button type="button" className={btnGhost} onClick={drop}>Throw it away</button></div>}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
        <div className="min-w-0 space-y-4">
          <div><label htmlFor="doc-title" className={`${lbl} mb-1 block`}>Title</label><input id="doc-title" value={title} maxLength={200} onChange={(e) => { setTitle(e.target.value); keep(); }} placeholder={labels.type === "notebook" ? "Intake v2: moved the roller closer" : "Zero the swerve modules"} className={`${inputCls} rounded-xl! py-3! font-display text-xl! font-bold`} /></div>
          <div><label htmlFor="doc-sum" className={`${lbl} mb-1 block`}>In one sentence</label><input id="doc-sum" value={summary} maxLength={300} onChange={(e) => { setSummary(e.target.value); keep(); }} placeholder={labels.type === "notebook" ? "What changed, and how it went" : "When you need this, and how long it takes"} className={inputCls} /></div>
          <div className={`${card}`}>{editor ? <Toolbar editor={editor} pick={pick} busy={adding} onFiles={(f) => files.current(f)} onMedia={() => setMedia(true)} /> : <div className="h-11" />}<EditorContent editor={editor} className="doc-prose px-4 py-4 sm:px-6" /></div>
        </div>
        <div className="min-w-0"><div className={`${card} p-4`}><LabelForm value={labels} onChange={(l) => { setLabels(l); setErr(null); dirty.current = true; }} start={false} /><div className="mt-4 empty:hidden"><PlacePick id={id} labels={labels} value={place} onChange={(p) => { setPlace(p); setErr(null); dirty.current = true; }} /></div></div></div>
      </div>
      <div className="sticky bottom-[72px] z-10 mt-4 flex flex-wrap items-center gap-3 md:bottom-3">
        <button type="button" onClick={save} disabled={saving || !!adding} className={`${btnCta} px-6! py-3! shadow-lg`}>{saving ? "Saving…" : "Save page"}</button>
        <button type="button" onClick={() => { dirty.current = false; router.back(); }} className={`${btnGhost} py-3! shadow-lg`}>Cancel</button>
        {err && <p role="alert" className={`${errorBox} !m-0 min-w-0 flex-1 bg-[color:var(--p-surface)]!`}>{err}</p>}
      </div>
      {media && <PhotoPick onClose={() => setMedia(false)} onPick={(p: Photo) => { addPicture(editor, { media: p.id, video: !!p.mime?.startsWith("video/"), alt: p.title === p.name?.replace(/\.\w+$/, "") ? "" : p.title }); setMedia(false); }} />}
    </Page>
  );
}
