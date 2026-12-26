"use client";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { srcUrl, type UrlMap } from "@/components/training/Blocks";
import Player from "../../m/[slug]/Player";
import RichEditor from "./RichEditor";
import { LayoutEditor, PlaceRow } from "./LayoutEditor";
import { CheckEditor, EmbedEditor, QuizEditor, TaskEditor } from "./QuestionEditors";
import {
  BLOCK_TYPES, BLOCK_WIDTHS, CALLOUT_TONES, FULL_ONLY, CODE_LANGS, LEVELS, areaLabel, driveFile, fmtSize, newBlock, newId, videoEmbed,
  type Block, type BlockType, type Draft, type ImageSrc, type Meta, type Section,
} from "@/lib/training";
import { cleanDraft } from "@/lib/training";
import { deleteModule, publishModule, requestReview, setModuleStatus, takeLock } from "../../actions";

// Draft saves and edit-lock checks go from the browser straight to Supabase
// (trn_save_draft / trn_lock check permissions and the lock themselves), so
// saving costs the website no server time. Publishing still goes through the
// server, which cleans the draft again before it goes live.
let sbClient: ReturnType<typeof createClient> | null = null;
const sb = () => (sbClient ??= createClient());
const dbError = (m: string) => m.replace(/^.*?ERROR:\s*/, "") || "Couldn't save.";
async function saveDraft(moduleId: string, draft: Draft): Promise<{ ok?: boolean; error?: string; lockedBy?: string; savedAt?: string }> {
  const { data, error } = await sb().rpc("trn_save_draft", { mod: moduleId, p_draft: cleanDraft(draft, moduleId) });
  if (error) return { error: dbError(error.message) };
  if (data) return { lockedBy: data as string };
  return { ok: true, savedAt: new Date().toISOString() };
}
async function checkLock(moduleId: string): Promise<{ lockedBy?: string }> {
  const { data } = await sb().rpc("trn_lock", { mod: moduleId, force: false });
  return data ? { lockedBy: data as string } : {};
}

type SaveState = "idle" | "saving" | "error";

// "Autosave this session": off by default, remembered in sessionStorage so it
// lasts until the browser tab closes. When on, saves 5s after typing stops.
const AUTOSAVE_KEY = "trn-autosave";
const AUTOSAVE_MS = 5000;
const autosaveListeners = new Set<() => void>();
function subscribeAutosave(cb: () => void) { autosaveListeners.add(cb); return () => { autosaveListeners.delete(cb); }; }
function readAutosave() { try { return sessionStorage.getItem(AUTOSAVE_KEY) === "1"; } catch { return false; } }
function writeAutosave(on: boolean) {
  try { if (on) sessionStorage.setItem(AUTOSAVE_KEY, "1"); else sessionStorage.removeItem(AUTOSAVE_KEY); } catch { /* private mode */ }
  autosaveListeners.forEach((cb) => cb());
}

export interface EditorProps {
  moduleId: string;
  slug: string;
  status: "draft" | "published" | "archived";
  hasPublished: boolean;
  initialDraft: Draft;
  initialUrls: UrlMap;
  lockedBy: string | null;
  canPublish: boolean;
  unpublishedChanges: boolean;
  review: { by: string; at: string; note: string | null } | null;
  areaOptions: { value: string; label: string }[];
  prereqOptions: { id: string; title: string }[];
  uploadMb: number;
  notice?: string;
  /** Low-power mode (daily CPU budget reached): autosave is off until midnight. */
  lean?: boolean;
}

const field = "w-full rounded border border-[color:var(--p-border)] bg-[color:var(--p-input-bg)] px-2 py-1.5 text-sm text-[color:var(--p-text)] placeholder:text-[color:var(--p-text-faint)]";
const label = "mb-1 block font-mono text-[0.62rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]";
const small = "rounded border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] px-2 py-1 text-xs text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)] disabled:opacity-40";
const cta = "rounded border-2 border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] px-4 py-2 text-sm font-bold text-[color:var(--p-cta-text)] hover:bg-[color:var(--p-cta-hover-bg)] disabled:opacity-60";
const ghost = "rounded border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] px-3 py-2 text-sm font-semibold text-[color:var(--p-text)] hover:bg-[color:var(--p-hint-bg)] disabled:opacity-50";
const card = "portal-surface rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)]";

function move<T>(arr: T[], from: number, to: number): T[] {
  if (to < 0 || to >= arr.length || from === to) return arr;
  const next = arr.slice();
  const [x] = next.splice(from, 1);
  next.splice(to, 0, x!);
  return next;
}

// ------------------------------------------------------------------ uploads

function useUpload(moduleId: string, uploadMb: number, addUrl: (path: string, url: string) => void) {
  return useCallback(async (f: File): Promise<{ path: string; name: string; size: number } | { error: string }> => {
    if (f.size > uploadMb * 1024 * 1024) return { error: `That file is ${fmtSize(f.size)}. The limit is ${uploadMb} MB.` };
    const safe = f.name.replace(/[^\w.\- ]+/g, "_").replace(/\s+/g, "-").slice(-120) || "file";
    const path = `modules/${moduleId}/${crypto.randomUUID()}-${safe}`;
    const sb = createClient();
    const { error } = await sb.storage.from("training").upload(path, f, { contentType: f.type || "application/octet-stream" });
    if (error) return { error: error.message };
    const { data } = await sb.storage.from("training").createSignedUrl(path, 3600);
    if (data?.signedUrl) addUrl(path, data.signedUrl);
    return { path, name: f.name, size: f.size };
  }, [moduleId, uploadMb, addUrl]);
}

type Uploader = ReturnType<typeof useUpload>;

function ImagePicker({ src, urls, upload, onChange, readOnly }: {
  src: ImageSrc | null; urls: UrlMap; upload: Uploader; onChange: (s: ImageSrc | null) => void; readOnly?: boolean;
}) {
  const [mode, setMode] = useState<"none" | "url">("none");
  const [url, setUrl] = useState(src?.kind === "url" ? src.url : "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const shown = srcUrl(src, urls);
  return (
    <div>
      {shown ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={shown} alt="" className="max-h-48 rounded border border-[color:var(--p-border)] object-contain" />
      ) : src ? <p className="text-xs text-[color:var(--p-text-faint)]">Image set (preview after reload).</p> : null}
      {!readOnly && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label className={`${small} cursor-pointer`}>
            {busy ? "Uploading…" : "Upload image"}
            <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              setBusy(true); setErr(null);
              const r = await upload(f);
              setBusy(false);
              if ("error" in r) setErr(r.error); else onChange({ kind: "upload", path: r.path, name: r.name });
            }} />
          </label>
          <button type="button" className={small} onClick={() => setMode(mode === "url" ? "none" : "url")}>Link to an image</button>
          {src && <button type="button" className={small} onClick={() => onChange(null)}>Remove</button>}
        </div>
      )}
      {mode === "url" && !readOnly && (
        <div className="mt-2 flex gap-2">
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…/picture.jpg" className={field} />
          <button type="button" className={small} onClick={() => {
            const u = url.trim();
            if (!/^https?:\/\//i.test(u)) { setErr("Paste a full link starting with https://"); return; }
            setErr(null); onChange({ kind: "url", url: u }); setMode("none");
          }}>Use</button>
        </div>
      )}
      {err && <p className="mt-1 text-xs text-[color:var(--p-error-text)]">{err}</p>}
    </div>
  );
}

// ------------------------------------------------------------------ one block

function parseStart(s: string): number | null {
  const t = s.trim();
  if (!t) return null;
  const parts = t.split(":").map((x) => parseInt(x, 10));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}
const fmtStart = (n: number | null) => (n == null ? "" : `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`);

function BlockEditor({ b, set, urls, upload, readOnly, modules, addUrl }: {
  b: Block; set: (patch: Partial<Block>) => void; urls: UrlMap; upload: Uploader; readOnly: boolean;
  modules: { id: string; title: string }[]; addUrl: (path: string, url: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  switch (b.type) {
    case "heading":
      return (
        <div className="flex gap-2">
          <select value={b.level} disabled={readOnly} onChange={(e) => set({ level: Number(e.target.value) === 3 ? 3 : 2 } as Partial<Block>)} className={`${field} w-auto`} aria-label="Heading size">
            <option value={2}>Large</option><option value={3}>Small</option>
          </select>
          <input value={b.text} readOnly={readOnly} onChange={(e) => set({ text: e.target.value } as Partial<Block>)} placeholder="Heading"
            className={`${field} font-display ${b.level === 2 ? "text-xl" : "text-base"} font-bold`} />
        </div>
      );
    case "text":
      return <RichEditor value={b.doc} readOnly={readOnly} onChange={(doc) => set({ doc } as Partial<Block>)} placeholder="Write something…" />;
    case "callout":
      return (
        <div className="grid gap-2">
          <div className="flex flex-wrap gap-1">
            {CALLOUT_TONES.map((t) => (
              <button key={t.value} type="button" disabled={readOnly} onClick={() => set({ tone: t.value } as Partial<Block>)}
                className={`rounded-full border px-2 py-0.5 text-xs ${b.tone === t.value ? "font-bold" : "opacity-70"}`}
                style={{ borderColor: t.color, color: t.color, background: b.tone === t.value ? `${t.color}1f` : undefined }}>
                {t.icon} {t.label}
              </button>
            ))}
          </div>
          <RichEditor value={b.doc} readOnly={readOnly} onChange={(doc) => set({ doc } as Partial<Block>)} placeholder="What should they know?" />
        </div>
      );
    case "image":
      return (
        <div className="grid gap-2">
          <ImagePicker src={b.src} urls={urls} upload={upload} readOnly={readOnly} onChange={(src) => set({ src } as Partial<Block>)} />
          <div className="grid gap-2 sm:grid-cols-2">
            <input value={b.caption} readOnly={readOnly} onChange={(e) => set({ caption: e.target.value } as Partial<Block>)} placeholder="Caption (optional)" className={field} />
            <input value={b.alt} readOnly={readOnly} onChange={(e) => set({ alt: e.target.value } as Partial<Block>)} placeholder="Describe the image for screen readers" className={field} />
          </div>
          <PlaceRow b={b} set={set} readOnly={readOnly} />
          <label className="flex items-center gap-2 text-xs text-[color:var(--p-text-muted)]">
            <input type="checkbox" checked={b.zoom} disabled={readOnly} onChange={(e) => set({ zoom: e.target.checked } as Partial<Block>)} /> Click to see full size
          </label>
        </div>
      );
    case "video": {
      const embed = b.url ? videoEmbed(b.url, b.start) : null;
      const drive = b.url ? driveFile(b.url) : null;
      return (
        <div className="grid gap-2">
          <div className="grid gap-2 sm:grid-cols-[1fr_120px]">
            <input value={b.url} readOnly={readOnly} onChange={(e) => set({ url: e.target.value } as Partial<Block>)} placeholder="YouTube, Vimeo or Google Drive link" className={field} />
            <input defaultValue={fmtStart(b.start)} readOnly={readOnly} disabled={!!drive} title={drive ? "Google Drive videos always start at the beginning" : undefined} onBlur={(e) => set({ start: parseStart(e.target.value) } as Partial<Block>)} placeholder="Start at 1:30" className={field} aria-label="Start time" />
          </div>
          {b.url && !embed && <p className="text-xs text-[color:var(--p-error-text)]">That doesn&apos;t look like a link to one YouTube, Vimeo or Google Drive video. Learners will get a plain link instead.</p>}
          {drive && (
            <p className="text-xs text-[color:var(--p-text-muted)]">
              ⚠️ Google Drive videos often won&apos;t play here on iPhones, iPads, Safari or private windows. Those learners have to use the &ldquo;Open in Google Drive&rdquo; link under the video. An Unlisted YouTube video plays for everyone.
            </p>
          )}
          {embed && (
            <div className="relative aspect-video max-w-md overflow-hidden rounded bg-black">
              <iframe src={embed} title="Video preview" className="absolute inset-0 size-full" loading="lazy" allowFullScreen />
            </div>
          )}
          <input value={b.caption} readOnly={readOnly} onChange={(e) => set({ caption: e.target.value } as Partial<Block>)} placeholder="Caption (optional)" className={field} />
          <PlaceRow b={b} set={set} readOnly={readOnly} />
          <p className="text-xs text-[color:var(--p-text-faint)]">Tip: upload team videos to YouTube as Unlisted, then paste the link. Keep the original in the team Google Drive, under 03 Training &amp; Safety → Training Videos.</p>
        </div>
      );
    }
    case "code":
      return (
        <div className="grid gap-2">
          <div className="grid gap-2 sm:grid-cols-[160px_1fr]">
            <select value={b.lang} disabled={readOnly} onChange={(e) => set({ lang: e.target.value } as Partial<Block>)} className={field} aria-label="Language">
              {CODE_LANGS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
            </select>
            <input value={b.filename} readOnly={readOnly} onChange={(e) => set({ filename: e.target.value } as Partial<Block>)} placeholder="File name (optional), e.g. RobotContainer.java" className={field} />
          </div>
          <textarea value={b.code} readOnly={readOnly} spellCheck={false} rows={Math.min(24, Math.max(4, b.code.split("\n").length + 1))}
            onChange={(e) => set({ code: e.target.value } as Partial<Block>)}
            onKeyDown={(e) => {
              if (e.key !== "Tab" || readOnly) return;
              e.preventDefault();
              const t = e.currentTarget; const s = t.selectionStart; const end = t.selectionEnd;
              const next = `${b.code.slice(0, s)}    ${b.code.slice(end)}`;
              set({ code: next } as Partial<Block>);
              requestAnimationFrame(() => { t.selectionStart = t.selectionEnd = s + 4; });
            }}
            placeholder="Paste or type code" className={`${field} bg-[#1e1b24] font-mono text-[0.82rem] leading-relaxed text-[#ece7f2]`} />
        </div>
      );
    case "file":
      return (
        <div className="grid gap-2">
          {b.path ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <b className="text-[color:var(--p-text)]">{b.name}</b>
              <span className="text-[color:var(--p-text-faint)]">{fmtSize(b.size)}</span>
              {urls[b.path] && <a href={urls[b.path]} target="_blank" rel="noopener noreferrer" className="text-[color:var(--p-accent)] underline">Open</a>}
            </div>
          ) : <p className="text-sm text-[color:var(--p-text-faint)]">No file yet.</p>}
          {!readOnly && (
            <label className={`${small} w-fit cursor-pointer`}>
              {busy ? "Uploading…" : b.path ? "Replace file" : "Upload file"}
              <input type="file" className="sr-only" disabled={busy} onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                setBusy(true); setErr(null);
                const r = await upload(f);
                setBusy(false);
                if ("error" in r) setErr(r.error); else set({ path: r.path, name: r.name, size: r.size } as Partial<Block>);
              }} />
            </label>
          )}
          {err && <p className="text-xs text-[color:var(--p-error-text)]">{err}</p>}
          <input value={b.note} readOnly={readOnly} onChange={(e) => set({ note: e.target.value } as Partial<Block>)} placeholder="Note (optional), e.g. Open in Onshape" className={field} />
        </div>
      );
    case "link":
      return (
        <div className="grid gap-2 sm:grid-cols-2">
          <input value={b.url} readOnly={readOnly} onChange={(e) => set({ url: e.target.value } as Partial<Block>)} placeholder="https://docs.wpilib.org/…" className={field} />
          <input value={b.title} readOnly={readOnly} onChange={(e) => set({ title: e.target.value } as Partial<Block>)} placeholder="Title, e.g. WPILib: Command-based" className={field} />
          <input value={b.note} readOnly={readOnly} onChange={(e) => set({ note: e.target.value } as Partial<Block>)} placeholder="Why read it (optional)" className={`${field} sm:col-span-2`} />
        </div>
      );
    case "divider":
      return <hr className="my-2 border-[color:var(--p-border-strong)]" />;
    case "layout":
      return <LayoutEditor b={b} set={set} urls={urls} readOnly={readOnly}
        block={(x, patch) => <BlockEditor b={x} set={patch} urls={urls} upload={upload} readOnly={readOnly} modules={modules} addUrl={addUrl} />} />;
    case "quiz":
      return <QuizEditor b={b} set={set} readOnly={readOnly} />;
    case "check":
      return <CheckEditor b={b} set={set} readOnly={readOnly} />;
    case "task":
      return <TaskEditor b={b} set={set} readOnly={readOnly} />;
    case "embed":
      return <EmbedEditor b={b} set={set} readOnly={readOnly} modules={modules} urls={urls} addUrl={addUrl} />;
  }
}

function Inserter({ onPick, open, setOpen }: { onPick: (t: BlockType) => void; open: boolean; setOpen: (o: boolean) => void }) {
  return (
    <div className="my-1 flex flex-col items-center">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        className="rounded-full border border-dashed border-[color:var(--p-border-strong)] px-3 py-0.5 text-xs text-[color:var(--p-text-muted)] hover:border-solid hover:text-[color:var(--p-accent)]">
        + Add block
      </button>
      {open && (
        <div className="portal-surface mt-2 grid w-full max-w-[520px] grid-cols-2 gap-1 rounded-xl border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] p-2 shadow-xl sm:grid-cols-3">
          {BLOCK_TYPES.map((t) => (
            <button key={t.type} type="button" onClick={() => { onPick(t.type); setOpen(false); }}
              className="flex flex-col justify-start rounded-lg p-2 text-left hover:bg-[color:var(--p-hint-bg)]">
              <b className="block text-sm text-[color:var(--p-text)]">{t.label}</b>
              <span className="text-xs text-[color:var(--p-text-muted)]">{t.hint}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ the editor

export default function Editor(p: EditorProps) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(p.initialDraft);
  const [urls, setUrls] = useState<UrlMap>(p.initialUrls);
  const [save, setSave] = useState<SaveState>("idle");
  const [savedJson, setSavedJson] = useState<string>(() => JSON.stringify(p.initialDraft));
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lockedBy, setLockedBy] = useState<string | null>(p.lockedBy);
  const [preview, setPreview] = useState(false);
  const [sIdx, setSIdx] = useState(0);
  const [inserter, setInserter] = useState<string | null>(null);
  const [panel, setPanel] = useState<"none" | "publish" | "review">("none");
  const [note, setNote] = useState("");
  const [tell, setTell] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(p.notice ?? null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [changesPending, setChangesPending] = useState(p.unpublishedChanges);
  const [dragId, setDragId] = useState<string | null>(null);
  const readOnly = !!lockedBy;

  const autosave = useSyncExternalStore(subscribeAutosave, readAutosave, () => false) && !p.lean;
  const latest = useRef(draft);
  const savedJsonRef = useRef(savedJson);
  const inflight = useRef(false);
  const again = useRef(false);
  useEffect(() => { latest.current = draft; }, [draft]);

  const addUrl = useCallback((path: string, url: string) => setUrls((u) => ({ ...u, [path]: url })), []);
  const upload = useUpload(p.moduleId, p.uploadMb, addUrl);

  const saveRef = useRef<() => Promise<void>>(async () => {});
  const doSave = useCallback(async () => {
    if (inflight.current) { again.current = true; return; }
    const snapshot = latest.current;
    const json = JSON.stringify(snapshot);
    // Nothing changed since the last good save: skip the server call.
    if (json === savedJsonRef.current) { setSave("idle"); return; }
    inflight.current = true;
    setSave("saving");
    const r = await saveDraft(p.moduleId, snapshot);
    inflight.current = false;
    if (r.lockedBy) { setLockedBy(r.lockedBy); setSave("error"); setError(`${r.lockedBy} is editing this module right now. Your last changes were not saved.`); return; }
    if (r.error) { setSave("error"); setError(r.error); return; }
    setError(null); setSavedAt(r.savedAt ?? null); setChangesPending(true); savedJsonRef.current = json; setSavedJson(json);
    if (again.current) { again.current = false; void saveRef.current(); } else setSave("idle");
  }, [p.moduleId]);
  useEffect(() => { saveRef.current = doSave; }, [doSave]);
  const draftJson = useMemo(() => JSON.stringify(draft), [draft]);
  const dirty = draftJson !== savedJson;

  // Autosave (only when switched on for this session) 5s after the last change.
  useEffect(() => {
    if (!autosave || !dirty || readOnly) return;
    const t = setTimeout(() => void doSave(), AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [draftJson, autosave, dirty, readOnly, doSave]);

  // Ctrl/Cmd+S saves the draft.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); if (!readOnly) void doSave(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doSave, readOnly]);

  // Keep the edit lock while the page is open and visible; notice if someone
  // took over. A hidden tab stops pinging and checks again when it comes back.
  useEffect(() => {
    const check = async () => {
      if (inflight.current || document.visibilityState !== "visible") return;
      const r = await checkLock(p.moduleId);
      if (r.lockedBy) setLockedBy(r.lockedBy);
    };
    const iv = setInterval(check, 60_000);
    const onVis = () => { if (document.visibilityState === "visible") void check(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(iv); document.removeEventListener("visibilitychange", onVis); };
  }, [p.moduleId]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty || save === "saving") e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [save, dirty]);

  // ---- draft edits
  const setMeta = (patch: Partial<Meta>) => setDraft((d) => ({ ...d, meta: { ...d.meta, ...patch } }));
  const setSections = (fn: (s: Section[]) => Section[]) => setDraft((d) => ({ ...d, sections: fn(d.sections) }));
  const section = draft.sections[Math.min(sIdx, draft.sections.length - 1)];
  const setBlocks = (fn: (b: Block[]) => Block[]) => {
    if (!section) return;
    setSections((ss) => ss.map((s) => (s.id === section.id ? { ...s, blocks: fn(s.blocks) } : s)));
  };
  const insertBlock = (at: number, type: BlockType) => setBlocks((bs) => { const n = bs.slice(); n.splice(at, 0, newBlock(type)); return n; });
  const patchBlock = (id: string, patch: Partial<Block>) => setBlocks((bs) => bs.map((b) => (b.id === id ? ({ ...b, ...patch } as Block) : b)));
  const moveToSection = (id: string, targetId: string) => {
    if (!section || targetId === section.id) return;
    const b = section.blocks.find((x) => x.id === id);
    if (!b) return;
    setSections((ss) => ss.map((s) => s.id === section.id ? { ...s, blocks: s.blocks.filter((x) => x.id !== id) }
      : s.id === targetId ? { ...s, blocks: [...s.blocks, b] } : s));
  };
  const addSection = () => {
    setSections((ss) => [...ss, { id: newId("s"), title: `Section ${ss.length + 1}`, blocks: [] }]);
    setSIdx(draft.sections.length);
  };
  const removeSection = (i: number) => {
    const s = draft.sections[i];
    if (!s) return;
    if (s.blocks.length && !window.confirm(`Delete "${s.title}" and its ${s.blocks.length} blocks?`)) return;
    setSections((ss) => ss.filter((_, j) => j !== i));
    setSIdx(Math.max(0, i - 1));
  };

  // ---- module actions
  const flush = async () => { if ((dirty || save === "error") && !readOnly) await doSave(); };
  const publish = async () => {
    setBusy(true); setMsg(null);
    const snapshot = latest.current;
    const r = await publishModule(p.moduleId, snapshot, note, tell && p.hasPublished);
    setBusy(false);
    if (r.lockedBy) { setLockedBy(r.lockedBy); return; }
    if (r.error) { setError(r.error); return; }
    setPanel("none"); setNote(""); setChangesPending(false); setSave("idle"); savedJsonRef.current = JSON.stringify(snapshot); setSavedJson(savedJsonRef.current); setSavedAt(r.savedAt ?? null);
    setMsg(`Published version ${r.version}. Learners see it now.`);
    router.refresh();
  };
  const review = async (cancel: boolean) => {
    setBusy(true); await flush();
    const r = await requestReview(p.moduleId, note, cancel);
    setBusy(false);
    if (r.error) { setError(r.error); return; }
    setPanel("none"); setNote("");
    setMsg(cancel ? "Review request withdrawn." : "Sent for review. A mentor or Lead in this area will publish it.");
    router.refresh();
  };
  const status = async (s: "draft" | "published" | "archived") => {
    setBusy(true);
    const r = await setModuleStatus(p.moduleId, s);
    setBusy(false);
    if (r.error) { setError(r.error); return; }
    setMsg(s === "archived" ? "Archived. Learners no longer see it; their progress is kept." : s === "draft" ? "Unpublished. Learners no longer see it." : "Back on the catalog.");
    router.refresh();
  };
  const remove = async () => {
    setBusy(true);
    const r = await deleteModule(p.moduleId);
    setBusy(false);
    if (r.error) { setError(r.error); setConfirmDelete(false); return; }
    router.push("/portal/training/manage");
  };

  const takeOver = async () => {
    const r = await takeLock(p.moduleId, true);
    if (r.error) { setError(r.error); return; }
    setLockedBy(null); setError(null);
    router.refresh();
  };

  const saveLabel = readOnly ? "Read only" : save === "saving" ? "Saving…" : save === "error" ? "Not saved" : dirty ? "Unsaved changes"
    : savedAt ? `Saved ${new Date(savedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "All changes saved";
  const statusLabel = p.status === "published" ? (changesPending ? "Published · draft has changes" : "Published") : p.status === "archived" ? "Archived" : "Draft";

  const areaChoices = [...p.areaOptions, ...draft.meta.areas.filter((a) => !p.areaOptions.some((o) => o.value === a)).map((a) => ({ value: a, label: areaLabel(a) }))];

  return (
    <div className="mt-4">
      {/* Top bar */}
      <div className={`${card} sticky top-2 z-20 flex flex-wrap items-center justify-between gap-3 px-4 py-2`}>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="rounded-full bg-[color:var(--p-hint-bg)] px-2 py-0.5 font-mono text-[0.62rem] uppercase tracking-[0.1em] text-[color:var(--p-accent)]">{statusLabel}</span>
          <span className={`text-xs ${save === "error" ? "text-[color:var(--p-error-text)]" : "text-[color:var(--p-text-muted)]"}`} role="status">{saveLabel}</span>
          {p.review && <span className="text-xs text-[color:var(--p-text-muted)]">In review (sent by {p.review.by})</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-[color:var(--p-text-muted)]"
            title="Off: only the Save button (or Ctrl+S) saves. On: saves 5 seconds after you stop typing, until you close this tab.">
            <input type="checkbox" checked={autosave} disabled={readOnly || p.lean} onChange={(e) => writeAutosave(e.target.checked)} />
            {p.lean ? "Autosave paused (low-power mode)" : "Autosave this session"}
          </label>
          <button type="button" className={ghost} disabled={readOnly || !dirty || save === "saving"} onClick={() => void doSave()}>
            {save === "saving" ? "Saving…" : "Save"}
          </button>
          <button type="button" className={ghost} onClick={() => setPreview(!preview)} aria-pressed={preview}>{preview ? "Back to editing" : "Preview as student"}</button>
          {p.canPublish ? (
            <button type="button" className={cta} disabled={readOnly || busy} onClick={() => setPanel(panel === "publish" ? "none" : "publish")}>
              {p.hasPublished ? "Publish changes" : "Publish"}
            </button>
          ) : p.review ? (
            <button type="button" className={ghost} disabled={busy} onClick={() => review(true)}>Withdraw review request</button>
          ) : (
            <button type="button" className={cta} disabled={readOnly || busy} onClick={() => setPanel(panel === "review" ? "none" : "review")}>Submit for review</button>
          )}
        </div>
      </div>

      {panel !== "none" && (
        <div className={`${card} mt-3 grid gap-2 p-4`}>
          <label className={label} htmlFor="pubnote">{panel === "publish" ? "What changed? (optional, shows in version history)" : "Note for the reviewer (optional)"}</label>
          <input id="pubnote" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className={field}
            placeholder={panel === "publish" ? "e.g. Added the safety video" : "e.g. Ready for a look, the last section still needs pictures"} />
          {panel === "publish" && p.hasPublished && (
            <label className="flex items-center gap-2 text-sm text-[color:var(--p-text)]">
              <input type="checkbox" checked={tell} onChange={(e) => setTell(e.target.checked)} />
              Tell people who already finished it (email and push, with the note above)
            </label>
          )}
          {panel === "publish" && p.review && p.review.note && <p className="text-sm text-[color:var(--p-text-muted)]">Reviewer note from {p.review.by}: “{p.review.note}”</p>}
          <div className="flex gap-2">
            <button type="button" className={cta} disabled={busy} onClick={() => (panel === "publish" ? publish() : review(false))}>
              {busy ? "Working…" : panel === "publish" ? "Publish now" : "Send for review"}
            </button>
            <button type="button" className={ghost} onClick={() => setPanel("none")}>Cancel</button>
          </div>
        </div>
      )}

      {lockedBy && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded border border-[color:var(--p-hint-border)] bg-[color:var(--p-hint-bg)] p-3 text-sm text-[color:var(--p-text)]" role="alert">
          <span><b>{lockedBy}</b> is editing this module. You can look, but changes won&apos;t save until they close it (2 minutes after their last save) or you take over.</span>
          <button type="button" className={small} onClick={takeOver}>Take over</button>
        </div>
      )}
      {error && !lockedBy && <p className="mt-3 rounded border border-[color:var(--p-error-border)] bg-[color:var(--p-error-bg)] p-3 text-sm text-[color:var(--p-error-text)]" role="alert">{error}</p>}
      {msg && <p className="mt-3 rounded border border-[color:var(--p-hint-border)] bg-[color:var(--p-hint-bg)] p-3 text-sm text-[color:var(--p-text)]" role="status">{msg}</p>}

      {preview ? (
        <Player moduleId={p.moduleId} title={draft.meta.title} sections={draft.sections} urls={urls} track={false} mode="preview"
          previewBanner={<p className="mb-4 rounded bg-[color:var(--p-hint-bg)] px-3 py-2 text-xs text-[color:var(--p-text-muted)]">Preview of your draft. Progress isn&apos;t recorded.</p>} />
      ) : (
        <div className="mt-4 grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)_280px]">
          {/* Sections */}
          <aside className={`${card} self-start p-3 lg:sticky lg:top-20`}>
            <div className={label}>Sections</div>
            <ol className="grid grid-cols-1 gap-0.5">
              {draft.sections.map((s, i) => (
                <li key={s.id} className="group flex min-w-0 items-center gap-1">
                  <button type="button" onClick={() => setSIdx(i)} aria-current={i === sIdx ? "step" : undefined} title={s.title}
                    className={`min-w-0 flex-1 truncate rounded px-2 py-1.5 text-left text-sm ${i === sIdx ? "bg-[color:var(--p-hint-bg)] font-semibold text-[color:var(--p-text)]" : "text-[color:var(--p-text-muted)] hover:bg-[color:var(--p-hint-bg)]"}`}>
                    {i + 1}. {s.title}
                  </button>
                  {!readOnly && (
                    <span className="flex shrink-0 opacity-60 group-hover:opacity-100">
                      <button type="button" className="px-1 text-xs" title="Move up" aria-label={`Move ${s.title} up`} disabled={i === 0}
                        onClick={() => { setSections((ss) => move(ss, i, i - 1)); if (sIdx === i) setSIdx(i - 1); }}>↑</button>
                      <button type="button" className="px-1 text-xs" title="Move down" aria-label={`Move ${s.title} down`} disabled={i === draft.sections.length - 1}
                        onClick={() => { setSections((ss) => move(ss, i, i + 1)); if (sIdx === i) setSIdx(i + 1); }}>↓</button>
                    </span>
                  )}
                </li>
              ))}
            </ol>
            {!readOnly && <button type="button" className={`${small} mt-2 w-full`} onClick={addSection}>+ Add section</button>}
          </aside>

          {/* Blocks */}
          <section className={`${card} min-w-0 p-4 sm:p-6`}>
            {section ? (
              <>
                <div className="flex items-start gap-2">
                  <input value={section.title} readOnly={readOnly} aria-label="Section title"
                    onChange={(e) => setSections((ss) => ss.map((s) => (s.id === section.id ? { ...s, title: e.target.value } : s)))}
                    className="w-full border-b border-transparent bg-transparent font-display text-3xl font-bold text-[color:var(--p-text)] outline-none focus:border-[color:var(--p-border-strong)]" />
                  {!readOnly && draft.sections.length > 1 && (
                    <button type="button" className={small} onClick={() => removeSection(sIdx)}>Delete section</button>
                  )}
                </div>
                {!readOnly && <Inserter open={inserter === "0"} setOpen={(o) => setInserter(o ? "0" : null)} onPick={(t) => insertBlock(0, t)} />}
                {section.blocks.map((b, i) => (
                  <div key={b.id}
                    onDragOver={(e) => { if (dragId) e.preventDefault(); }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (!dragId) return;
                      setBlocks((bs) => move(bs, bs.findIndex((x) => x.id === dragId), i));
                      setDragId(null);
                    }}>
                    <div className={`group rounded-lg border p-3 ${dragId === b.id ? "opacity-50" : ""} border-[color:var(--p-border)] hover:border-[color:var(--p-border-strong)]`}>
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="flex items-center gap-2">
                          {!readOnly && (
                            <span draggable onDragStart={() => setDragId(b.id)} onDragEnd={() => setDragId(null)}
                              className="cursor-grab select-none px-1 text-[color:var(--p-text-faint)]" title="Drag to move" aria-hidden>⋮⋮</span>
                          )}
                          <span className="font-mono text-[0.6rem] uppercase tracking-[0.12em] text-[color:var(--p-accent)]">{BLOCK_TYPES.find((t) => t.type === b.type)?.label}</span>
                          {readOnly && b.w && <span className="text-[0.65rem] text-[color:var(--p-text-faint)]">{BLOCK_WIDTHS.find((o) => o.value === b.w)?.label}</span>}
                        </span>
                        {!readOnly && (
                          <span className="flex flex-wrap items-center gap-1 opacity-70 group-hover:opacity-100">
                            <button type="button" className={small} disabled={i === 0} onClick={() => setBlocks((bs) => move(bs, i, i - 1))} aria-label="Move up">↑</button>
                            <button type="button" className={small} disabled={i === section.blocks.length - 1} onClick={() => setBlocks((bs) => move(bs, i, i + 1))} aria-label="Move down">↓</button>
                            {!FULL_ONLY.includes(b.type) && (
                              <select className={`${small} max-w-[120px]`} value={b.w ?? ""} aria-label="Width" title="Width on wide screens (phones always stack)"
                                onChange={(e) => patchBlock(b.id, { w: (e.target.value || undefined) as Block["w"] })}>
                                {BLOCK_WIDTHS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                              </select>
                            )}
                            <button type="button" className={small} onClick={() => setBlocks((bs) => { const n = bs.slice(); n.splice(i + 1, 0, { ...structuredClone(b), id: newId() }); return n; })}>Duplicate</button>
                            {draft.sections.length > 1 && (
                              <select className={`${small} max-w-[130px]`} value="" aria-label="Move to section"
                                onChange={(e) => { if (e.target.value) moveToSection(b.id, e.target.value); }}>
                                <option value="">Move to…</option>
                                {draft.sections.filter((s) => s.id !== section.id).map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
                              </select>
                            )}
                            <button type="button" className={small} onClick={() => setBlocks((bs) => bs.filter((x) => x.id !== b.id))}>Delete</button>
                          </span>
                        )}
                      </div>
                      <BlockEditor b={b} readOnly={readOnly} urls={urls} upload={upload} modules={p.prereqOptions} addUrl={addUrl} set={(patch) => patchBlock(b.id, patch)} />
                    </div>
                    {!readOnly && <Inserter open={inserter === b.id} setOpen={(o) => setInserter(o ? b.id : null)} onPick={(t) => insertBlock(i + 1, t)} />}
                  </div>
                ))}
                {!section.blocks.length && <p className="mt-2 text-center text-sm text-[color:var(--p-text-faint)]">Empty section. Add a block to start.</p>}
              </>
            ) : <p className="text-sm text-[color:var(--p-text-muted)]">Add a section to start.</p>}
          </section>

          {/* Module settings */}
          <aside className={`${card} grid content-start gap-3 self-start p-4`}>
            <div className={label}>Module</div>
            <Labeled text="Title"><input value={draft.meta.title} readOnly={readOnly} maxLength={140} onChange={(e) => setMeta({ title: e.target.value })} className={field} /></Labeled>
            <Labeled text="Summary"><textarea value={draft.meta.summary} readOnly={readOnly} maxLength={600} rows={3} onChange={(e) => setMeta({ summary: e.target.value })} placeholder="One or two lines for the catalog" className={field} /></Labeled>
            <Labeled text="Areas">
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                {areaChoices.map((a) => (
                  <label key={a.value} className="flex items-center gap-1.5 text-sm text-[color:var(--p-text)]">
                    <input type="checkbox" disabled={readOnly || !p.areaOptions.some((o) => o.value === a.value)} checked={draft.meta.areas.includes(a.value)}
                      onChange={(e) => setMeta({ areas: e.target.checked ? [...draft.meta.areas, a.value] : draft.meta.areas.filter((x) => x !== a.value) })} />
                    {a.label}
                  </label>
                ))}
              </div>
            </Labeled>
            <div className="grid grid-cols-2 gap-2">
              <Labeled text="Level">
                <select value={draft.meta.level} disabled={readOnly} onChange={(e) => setMeta({ level: e.target.value as Meta["level"] })} className={field}>
                  {LEVELS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
                </select>
              </Labeled>
              <Labeled text="Minutes">
                <input type="number" min={1} max={600} value={draft.meta.est_minutes ?? ""} readOnly={readOnly}
                  onChange={(e) => setMeta({ est_minutes: e.target.value ? Number(e.target.value) : null })} className={field} placeholder="20" />
              </Labeled>
            </div>
            <Labeled text="Tags">
              <input defaultValue={draft.meta.tags.join(", ")} readOnly={readOnly} placeholder="wpilib, java, safety"
                onBlur={(e) => setMeta({ tags: e.target.value.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 12) })} className={field} />
            </Labeled>
            <Labeled text="Do these first">
              {p.prereqOptions.length ? (
                <div className="max-h-40 overflow-y-auto rounded border border-[color:var(--p-border)] p-2">
                  {p.prereqOptions.map((o) => (
                    <label key={o.id} className="flex items-start gap-1.5 py-0.5 text-sm text-[color:var(--p-text)]">
                      <input type="checkbox" className="mt-1" disabled={readOnly} checked={draft.meta.prereqs.includes(o.id)}
                        onChange={(e) => setMeta({ prereqs: e.target.checked ? [...draft.meta.prereqs, o.id] : draft.meta.prereqs.filter((x) => x !== o.id) })} />
                      {o.title}
                    </label>
                  ))}
                </div>
              ) : <p className="text-xs text-[color:var(--p-text-faint)]">No other published modules yet.</p>}
              {draft.meta.prereqs.length > 0 && (
                <select value={draft.meta.prereq_mode} disabled={readOnly} onChange={(e) => setMeta({ prereq_mode: e.target.value === "hard" ? "hard" : "soft" })} className={`${field} mt-2`}>
                  <option value="soft">Recommend them (can still open)</option>
                  <option value="hard">Require them (locked until done)</option>
                </select>
              )}
            </Labeled>
            <Labeled text="Cover image">
              <ImagePicker src={draft.meta.cover} urls={urls} upload={upload} readOnly={readOnly} onChange={(cover) => setMeta({ cover })} />
            </Labeled>

            <div className="mt-2 grid gap-1.5 border-t border-[color:var(--p-border)] pt-3 text-sm">
              {p.hasPublished && <Link href={`/portal/training/m/${p.slug}`} className="text-[color:var(--p-accent)]">View published version</Link>}
              <Link href={`/portal/training/edit/${p.moduleId}/history`} className="text-[color:var(--p-accent)]">Version history</Link>
              {p.hasPublished && <Link href={`/portal/training/edit/${p.moduleId}/learners`} className="text-[color:var(--p-accent)]">Learners</Link>}
              {p.canPublish && p.status === "published" && (
                <>
                  <button type="button" className="text-left text-[color:var(--p-accent)]" disabled={busy} onClick={() => status("draft")}>Unpublish</button>
                  <button type="button" className="text-left text-[color:var(--p-accent)]" disabled={busy} onClick={() => status("archived")}>Archive</button>
                </>
              )}
              {p.canPublish && p.status !== "published" && p.hasPublished && (
                <button type="button" className="text-left text-[color:var(--p-accent)]" disabled={busy} onClick={() => status("published")}>Put the last published version back</button>
              )}
              {(p.canPublish || !p.hasPublished) && (
                confirmDelete ? (
                  <span className="flex flex-wrap items-center gap-2">
                    <button type="button" className="font-semibold text-[color:var(--p-error-text)]" disabled={busy} onClick={remove}>Yes, delete for good</button>
                    <button type="button" className="text-[color:var(--p-text-muted)]" onClick={() => setConfirmDelete(false)}>Cancel</button>
                  </span>
                ) : (
                  <button type="button" className="text-left text-[color:var(--p-error-text)]" onClick={() => setConfirmDelete(true)}>Delete module</button>
                )
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}

function Labeled({ text, children }: { text: string; children: ReactNode }) {
  return (
    <div>
      <span className={label}>{text}</span>
      {children}
    </div>
  );
}

