// Training app: shared types, labels and the draft sanitizer (client + server).
// Module content is JSON: { meta, sections: [{ id, title, blocks: [...] }] }.
// See supabase/migrations/0025_training.sql.
import { MENTOR_TITLES } from "@/lib/roles";
import type { Member } from "@/lib/auth";
import { MAX_CELLS, MAX_LAYERS, cellShare, layDir, pictureBox, type LayDir, type PicSide, type Shape } from "@/lib/page-layout";

export const TRN_PERMS = [
  "take", "progress", "author", "publish", "signoff", "assign", "all_areas", "manage_areas", "badges", "settings", "manage_permissions",
] as const;
export type TrnPerm = (typeof TRN_PERMS)[number];

// ------------------------------------------------------------------ areas

/** Mentor areas from the role tree, plus General and Safety. */
export const AREAS: { value: string; label: string }[] = [
  ...MENTOR_TITLES.filter((t) => t.value).map((t) => ({ value: t.value, label: t.label })),
  { value: "general", label: "General" },
  { value: "safety", label: "Safety" },
];
export const AREA_COLORS: Record<string, string> = {
  programming: "#1e40af", mechanical: "#0f766e", build: "#b45309", business: "#166534",
  media: "#7c3aed", drive_team: "#be123c", general: "#475569", safety: "#c2410c",
};
export const areaLabel = (a: string) =>
  AREAS.find((x) => x.value === a)?.label ?? a.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
export const areaColor = (a: string) => AREA_COLORS[a] ?? "#64748b";

export const LEVELS = [
  { value: "intro", label: "Intro" },
  { value: "intermediate", label: "Intermediate" },
  { value: "advanced", label: "Advanced" },
] as const;
export type Level = (typeof LEVELS)[number]["value"];
export const levelLabel = (l: string) => LEVELS.find((x) => x.value === l)?.label ?? l;

// ------------------------------------------------------------------ content types

/** Tiptap / ProseMirror JSON, limited to the marks and nodes the editor allows. */
export interface RichNode {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  content?: RichNode[];
}

export type ImageSrc = { kind: "upload"; path: string; name?: string } | { kind: "url"; url: string };

export type CalloutTone = "tip" | "note" | "warning" | "safety";
export const CALLOUT_TONES: { value: CalloutTone; label: string; icon: string; color: string }[] = [
  { value: "tip", label: "Tip", icon: "💡", color: "#15803d" },
  { value: "note", label: "Note", icon: "ℹ️", color: "#1e40af" },
  { value: "warning", label: "Warning", icon: "⚠️", color: "#b45309" },
  { value: "safety", label: "Safety", icon: "⛑️", color: "#b91c1c" },
];

export const CODE_LANGS = [
  { value: "java", label: "Java" },
  { value: "python", label: "Python" },
  { value: "cpp", label: "C++" },
  { value: "kotlin", label: "Kotlin" },
  { value: "javascript", label: "JavaScript" },
  { value: "typescript", label: "TypeScript" },
  { value: "json", label: "JSON" },
  { value: "yaml", label: "YAML" },
  { value: "xml", label: "XML" },
  { value: "bash", label: "Shell" },
  { value: "plaintext", label: "Plain text" },
] as const;

// Questions for quizzes and checks for understanding. Answer keys (correct,
// accepted, explanation) are stripped before learners get the content and
// grading happens in the database (0026_training_v2.sql).
export type QuestionKind = "single" | "multi" | "truefalse" | "short";
export const QUESTION_KINDS: { value: QuestionKind; label: string }[] = [
  { value: "single", label: "One answer" },
  { value: "multi", label: "Pick all that apply" },
  { value: "truefalse", label: "True or false" },
  { value: "short", label: "Short answer" },
];
export interface QOption { id: string; text: string; correct?: boolean }
export interface Question {
  id: string;
  kind: QuestionKind;
  prompt: string;
  options: QOption[];
  /** Short answer: accepted answers (case and spacing ignored). */
  accepted?: string[];
  explanation?: string;
}
export type EvidenceMode = "none" | "optional" | "required";
export const EVIDENCE_MODES: { value: EvidenceMode; label: string }[] = [
  { value: "none", label: "No photo" },
  { value: "optional", label: "Photo optional" },
  { value: "required", label: "Photo required" },
];

/** Result of grading one question (from trn_quiz_submit / trn_check_answer). */
export interface QResult { id: string; correct: boolean; correct_options: string[]; accepted: string[] | null; explanation: string | null }

/** How wide a block sits on a row (wide screens only; phones always stack). Missing = full width. */
export type BlockWidth = "half" | "third" | "quarter";
export const BLOCK_WIDTHS: { value: "" | BlockWidth; label: string }[] = [
  { value: "", label: "Full width" },
  { value: "half", label: "Half width" },
  { value: "third", label: "One third" },
  { value: "quarter", label: "One quarter" },
];
/** Blocks that always take the full row. */
export const FULL_ONLY: string[] = ["heading", "divider", "embed", "layout"];

/** A section of a layout. `g` is how much of the row it takes. */
export interface Cell { id: string; g: number; blocks: Block[] }
/** How wide an image or video is (percent) and where it sits. Words go beside it on the left or right. */
export interface PicPlace { size?: number | null; side?: PicSide | null }

export type Block = ({ w?: BlockWidth }) & (
  | { id: string; type: "heading"; level: 2 | 3; text: string }
  | { id: string; type: "text"; doc: RichNode }
  | { id: string; type: "callout"; tone: CalloutTone; doc: RichNode }
  | { id: string; type: "image"; src: ImageSrc | null; caption: string; alt: string; zoom: boolean } & PicPlace
  | { id: string; type: "video"; url: string; start: number | null; caption: string } & PicPlace
  | { id: string; type: "layout"; dir: LayDir; cells: Cell[] }
  | { id: string; type: "code"; lang: string; code: string; filename: string }
  | { id: string; type: "file"; path: string; name: string; size: number; note: string }
  | { id: string; type: "link"; url: string; title: string; note: string }
  | { id: string; type: "divider" }
  | { id: string; type: "quiz"; title: string; mode: "graded" | "practice"; pass_pct: number; draw: number | null; shuffle: boolean; max_attempts: number | null; questions: Question[] }
  | { id: string; type: "check"; question: Question }
  | { id: string; type: "task"; title: string; instructions: RichNode; evidence: EvidenceMode }
  /** A section of another published module, shown in place (resolved on the server; never saved). */
  | { id: string; type: "embed"; module_id: string; section_id: string; resolved?: EmbedResolved | null });

export interface EmbedResolved { module_title: string; module_slug: string; section_title: string; blocks: Block[] }

export type BlockType = Block["type"];

export const BLOCK_TYPES: { type: BlockType; label: string; hint: string }[] = [
  { type: "text", label: "Text", hint: "Paragraphs, lists, links" },
  { type: "heading", label: "Heading", hint: "A title inside the section" },
  { type: "callout", label: "Callout", hint: "Tip, note, warning or safety box" },
  { type: "image", label: "Image", hint: "Upload or link a picture" },
  { type: "video", label: "Video", hint: "YouTube, Vimeo or Google Drive" },
  { type: "layout", label: "Layout", hint: "Columns, rows or a grid for pictures and words" },
  { type: "code", label: "Code", hint: "Highlighted code with a copy button" },
  { type: "file", label: "File", hint: "PDF, CAD, slides to download" },
  { type: "link", label: "Link", hint: "A resource on another site" },
  { type: "divider", label: "Divider", hint: "A line between parts" },
  { type: "check", label: "Check", hint: "One question to check understanding (not graded)" },
  { type: "quiz", label: "Quiz", hint: "Graded or practice questions; retries mix in new ones" },
  { type: "task", label: "Hands-on task", hint: "Do it for real; a mentor signs it off" },
  { type: "embed", label: "Shared section", hint: "Show a section of another module (e.g. a safety intro)" },
];
export const INTERACTIVE: BlockType[] = ["quiz", "check", "task"];
/** What a layout's sections can hold. Never questions, tasks or shared sections: the database only looks for those
 *  (to grade them, and to hide their answers) among a lesson section's own blocks. */
export const CELL_TYPES: BlockType[] = ["text", "image", "video", "heading", "callout", "code", "file", "link", "divider"];
export const newCell = (blocks: Block[] = []): Cell => ({ id: newId("c"), g: 2, blocks });
/** A layout from a ready-made structure. `first` goes in its first section. */
export const newLayout = (s: Shape, first: Block[] = []): Extract<Block, { type: "layout" }> =>
  ({ id: newId(), type: "layout", dir: s.dir, cells: s.parts.map((p, i) => ({ ...newCell(p.in ? [newLayout(p.in, i ? [] : first)] : i ? [] : first), g: p.g })) });

export interface Section { id: string; title: string; blocks: Block[] }

export interface Meta {
  title: string;
  summary: string;
  areas: string[];
  level: Level;
  est_minutes: number | null;
  tags: string[];
  prereqs: string[];
  prereq_mode: "soft" | "hard";
  cover: ImageSrc | null;
}

export interface Draft { meta: Meta; sections: Section[] }
export interface Content { sections: Section[] }

export interface ModuleRow {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  cover: ImageSrc | null;
  areas: string[];
  level: Level;
  est_minutes: number | null;
  tags: string[];
  prereqs: string[];
  prereq_mode: "soft" | "hard";
  status: "draft" | "published" | "archived";
  published_version_id: string | null;
  published_at: string | null;
  published_by: string | null;
  review_requested_by: string | null;
  review_requested_at: string | null;
  review_note: string | null;
  owner_id: string | null;
  created_at: string;
  /** Section ids of the published version (for progress). */
  section_ids: string[];
}
export const MODULE_COLS =
  "id, slug, title, summary, cover, areas, level, est_minutes, tags, prereqs, prereq_mode, status, published_version_id, published_at, published_by, review_requested_by, review_requested_at, review_note, owner_id, created_at, section_ids";

export interface ProgressRow {
  member_id: string;
  module_id: string;
  version_id: string | null;
  /** ready = everything done except sign-offs still waiting on a mentor. */
  status: "in_progress" | "ready" | "completed";
  last_section: string | null;
  sections_viewed: string[];
  started_at: string;
  completed_at: string | null;
  seconds_spent: number;
  last_seen_at: string;
}

// ------------------------------------------------------------------ helpers

export const newId = (prefix = "b") => `${prefix}${Math.random().toString(36).slice(2, 10)}`;

export const emptyDoc = (): RichNode => ({ type: "doc", content: [{ type: "paragraph" }] });

export function newBlock(type: BlockType): Block {
  const id = newId();
  switch (type) {
    case "heading": return { id, type, level: 2, text: "" };
    case "text": return { id, type, doc: emptyDoc() };
    case "callout": return { id, type, tone: "tip", doc: emptyDoc() };
    case "image": return { id, type, src: null, caption: "", alt: "", zoom: true };
    case "video": return { id, type, url: "", start: null, caption: "" };
    case "code": return { id, type, lang: "java", code: "", filename: "" };
    case "file": return { id, type, path: "", name: "", size: 0, note: "" };
    case "link": return { id, type, url: "", title: "", note: "" };
    case "divider": return { id, type };
    case "layout": return { id, type, dir: "row", cells: [] };
    case "quiz": return { id, type, title: "Quiz", mode: "graded", pass_pct: 80, draw: null, shuffle: true, max_attempts: null, questions: [newQuestion("single")] };
    case "check": return { id, type, question: newQuestion("single") };
    case "task": return { id, type, title: "", instructions: emptyDoc(), evidence: "optional" };
    case "embed": return { id, type, module_id: "", section_id: "" };
  }
}

export function newQuestion(kind: QuestionKind): Question {
  const id = newId("q");
  if (kind === "truefalse") return { id, kind, prompt: "", options: [{ id: "t", text: "True", correct: true }, { id: "f", text: "False" }], explanation: "" };
  if (kind === "short") return { id, kind, prompt: "", options: [], accepted: [""], explanation: "" };
  return { id, kind, prompt: "", options: [{ id: newId("o"), text: "", correct: true }, { id: newId("o"), text: "" }], explanation: "" };
}

/** Grade a question locally (editor preview only; learners are graded in SQL). */
export function gradeLocal(q: Question, ans: unknown): QResult {
  const right = q.options.filter((o) => o.correct).map((o) => o.id);
  const norm = (t: string) => t.trim().toLowerCase().replace(/\s+/g, " ");
  let ok = false;
  if (q.kind === "short") ok = typeof ans === "string" && norm(ans) !== "" && (q.accepted ?? []).some((a) => norm(a) === norm(ans));
  else if (q.kind === "multi") {
    const chosen = new Set(Array.isArray(ans) ? ans : []);
    ok = right.length > 0 && right.length === chosen.size && right.every((r) => chosen.has(r));
  } else ok = typeof ans === "string" && right.includes(ans);
  return { id: q.id, correct: ok, correct_options: right, accepted: q.kind === "short" ? q.accepted ?? [] : null, explanation: q.explanation || null };
}

/** Is an answer filled in enough to submit? */
export const answered = (q: Question, ans: unknown) =>
  q.kind === "multi" ? Array.isArray(ans) && ans.length > 0 : typeof ans === "string" && ans.trim() !== "";

/** Every Storage path the content points at (to sign them in one call). */
export function uploadPaths(sections: Section[], cover?: ImageSrc | null): string[] {
  const out: string[] = [];
  if (cover?.kind === "upload") out.push(cover.path);
  for (const s of sections) for (const b of s.blocks) {
    if (b.type === "image" && b.src?.kind === "upload") out.push(b.src.path);
    if (b.type === "file" && b.path) out.push(b.path);
    if (b.type === "layout") out.push(...uploadPaths(b.cells.map((c) => ({ id: "", title: "", blocks: c.blocks }))));
    if (b.type === "embed" && b.resolved) out.push(...uploadPaths([{ id: "", title: "", blocks: b.resolved.blocks }]));
  }
  return Array.from(new Set(out));
}

export function safeUrl(u: unknown): string | null {
  if (typeof u !== "string") return null;
  const s = u.trim();
  if (!s) return null;
  try {
    const url = new URL(s);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * A link to one Google Drive file → its embed and "open" URLs, or null (folders, Docs, other sites).
 * Uses only the file's ID, so renaming or moving the file in Drive never breaks a lesson.
 * Drive decides who can watch: the viewer must be signed in to a Google account with access.
 * Browsers that block third-party cookies (Safari, all of iOS) can't play the embed, so always show "open" too.
 */
export function driveFile(url: string): { embed: string; open: string } | null {
  const u = safeUrl(url);
  if (!u) return null;
  const p = new URL(u);
  if (p.hostname !== "drive.google.com") return null;
  const id = p.pathname.match(/^\/(?:a\/[^/]+\/)?file\/(?:u\/\d+\/)?d\/([\w-]+)/)?.[1]
    ?? (/^\/(?:u\/\d+\/)?(?:open|uc)$/.test(p.pathname) ? p.searchParams.get("id") : null);
  if (!id || !/^[\w-]{20,100}$/.test(id)) return null;
  // Some older files also need the resource key from their share link.
  const rk = p.searchParams.get("resourcekey");
  const q = rk && /^[\w-]{1,100}$/.test(rk) ? `?resourcekey=${rk}` : "";
  return { embed: `https://drive.google.com/file/d/${id}/preview${q}`, open: `https://drive.google.com/file/d/${id}/view${q}` };
}

/** YouTube / Vimeo / Google Drive link → embed URL, or null. The start time is ignored for Drive. */
export function videoEmbed(url: string, start?: number | null): string | null {
  const u = safeUrl(url);
  if (!u) return null;
  const p = new URL(u);
  const host = p.hostname.replace(/^www\.|^m\./, "");
  let yt: string | null = null;
  if (host === "youtu.be") yt = p.pathname.slice(1).split("/")[0] ?? null;
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (p.pathname === "/watch") yt = p.searchParams.get("v");
    else {
      const m = p.pathname.match(/^\/(?:embed|shorts|live|v)\/([\w-]{6,})/);
      yt = m?.[1] ?? null;
    }
  }
  if (yt && /^[\w-]{6,20}$/.test(yt)) {
    const t = start ?? (Number(p.searchParams.get("t")?.replace(/s$/, "")) || null);
    return `https://www.youtube-nocookie.com/embed/${yt}?rel=0${t ? `&start=${Math.floor(t)}` : ""}`;
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const m = p.pathname.match(/(\d{5,})/);
    if (m) return `https://player.vimeo.com/video/${m[1]}${start ? `#t=${Math.floor(start)}s` : ""}`;
  }
  return driveFile(u)?.embed ?? null;
}

export function fmtMinutes(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (m < 1) return seconds > 0 ? "under 1 min" : "0 min";
  if (m < 60) return `about ${m} min`;
  const h = Math.floor(m / 60);
  return `about ${h} h ${m % 60 ? `${m % 60} min` : ""}`.trim();
}

export function fmtSize(bytes: number): string {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export const shortDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" }) : "";

// ------------------------------------------------------------------ sanitizer
// Everything from the editor passes through here before it is saved, so the
// renderer only ever sees known shapes (no raw HTML anywhere).

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const ID = /^[a-z0-9]{1,24}$/i;
const cleanId = (v: unknown, prefix: string) => (typeof v === "string" && ID.test(v) ? v : newId(prefix));

const MARKS = new Set(["bold", "italic", "underline", "strike", "code", "link"]);
const NODES = new Set(["doc", "paragraph", "text", "hardBreak", "bulletList", "orderedList", "listItem", "blockquote"]);

function cleanRich(n: unknown, depth = 0): RichNode | null {
  if (!n || typeof n !== "object" || depth > 12) return null;
  const node = n as RichNode;
  if (!NODES.has(node.type)) {
    // Unknown node (pasted heading, image…): keep its text as a paragraph.
    const kids = Array.isArray(node.content) ? node.content.map((c) => cleanRich(c, depth + 1)).filter(Boolean) as RichNode[] : [];
    return kids.length ? { type: "paragraph", content: kids.filter((k) => k.type === "text" || k.type === "hardBreak") } : null;
  }
  if (node.type === "text") {
    const text = str(node.text, 20000);
    if (!text) return null;
    const marks = (Array.isArray(node.marks) ? node.marks : [])
      .filter((m) => m && MARKS.has(m.type))
      .map((m) => {
        if (m.type !== "link") return { type: m.type };
        const href = safeUrl(m.attrs?.href) ?? (typeof m.attrs?.href === "string" && /^mailto:[^\s]+$/.test(m.attrs.href) ? m.attrs.href : null);
        return href ? { type: "link", attrs: { href } } : null;
      })
      .filter(Boolean) as RichNode["marks"];
    return marks && marks.length ? { type: "text", text, marks } : { type: "text", text };
  }
  if (node.type === "hardBreak") return { type: "hardBreak" };
  const content = (Array.isArray(node.content) ? node.content : []).slice(0, 500)
    .map((c) => cleanRich(c, depth + 1)).filter(Boolean) as RichNode[];
  const out: RichNode = { type: node.type };
  if (node.type === "orderedList" && typeof node.attrs?.start === "number") out.attrs = { start: Math.max(1, Math.floor(node.attrs.start)) };
  if (content.length) out.content = content;
  return out;
}

function cleanSrc(v: unknown): ImageSrc | null {
  if (!v || typeof v !== "object") return null;
  const s = v as Record<string, unknown>;
  if (s.kind === "upload" && typeof s.path === "string" && /^modules\/[0-9a-f-]{36}\/[^/]{1,200}$/.test(s.path)) {
    return { kind: "upload", path: s.path, name: str(s.name, 200) };
  }
  if (s.kind === "url") {
    const url = safeUrl(s.url);
    return url ? { kind: "url", url } : null;
  }
  return null;
}

function cleanQuestion(v: unknown, seen: Set<string>): Question | null {
  if (!v || typeof v !== "object") return null;
  const q = v as Record<string, unknown>;
  let id = cleanId(q.id, "q");
  while (seen.has(id)) id = newId("q");
  seen.add(id);
  const kind = QUESTION_KINDS.some((k) => k.value === q.kind) ? (q.kind as QuestionKind) : "single";
  const prompt = str(q.prompt, 1000);
  const explanation = str(q.explanation, 1000);
  if (kind === "short") {
    const accepted = (Array.isArray(q.accepted) ? q.accepted : []).map((a) => str(a, 200)).slice(0, 20);
    return { id, kind, prompt, options: [], accepted: accepted.length ? accepted : [""], explanation };
  }
  const optSeen = new Set<string>();
  let options = (Array.isArray(q.options) ? q.options : []).slice(0, 12).map((o) => {
    const x = (o && typeof o === "object" ? o : {}) as Record<string, unknown>;
    let oid = cleanId(x.id, "o");
    while (optSeen.has(oid)) oid = newId("o");
    optSeen.add(oid);
    return { id: oid, text: str(x.text, 500), correct: x.correct === true };
  });
  if (kind === "truefalse") {
    const t = options.find((o) => o.id === "t")?.correct ?? true;
    options = [{ id: "t", text: "True", correct: t }, { id: "f", text: "False", correct: !t }];
  } else if (kind === "single") {
    const first = options.findIndex((o) => o.correct);
    options = options.map((o, i) => ({ ...o, correct: i === first }));
  }
  return { id, kind, prompt, options: options.map((o) => (o.correct ? o : { id: o.id, text: o.text })), explanation };
}

function cleanBlock(v: unknown, layer = 0): Block | null {
  const b = cleanBlockBody(v, layer);
  if (!b) return null;
  if (b.type === "image" || b.type === "video") { const { size, side } = pictureBox(v as PicPlace); if (size) b.size = size; if (side) b.side = side; }
  const w = (v as Record<string, unknown>).w;
  if ((w === "half" || w === "third" || w === "quarter") && !FULL_ONLY.includes(b.type)) b.w = w;
  return b;
}

function cleanBlockBody(v: unknown, layer: number): Block | null {
  if (!v || typeof v !== "object") return null;
  const b = v as Record<string, unknown>;
  const id = cleanId(b.id, "b");
  switch (b.type) {
    case "heading": return { id, type: "heading", level: b.level === 3 ? 3 : 2, text: str(b.text, 200) };
    case "text": return { id, type: "text", doc: cleanRich(b.doc) ?? emptyDoc() };
    case "callout": return {
      id, type: "callout", doc: cleanRich(b.doc) ?? emptyDoc(),
      tone: CALLOUT_TONES.some((t) => t.value === b.tone) ? (b.tone as CalloutTone) : "note",
    };
    case "image": return { id, type: "image", src: cleanSrc(b.src), caption: str(b.caption, 300), alt: str(b.alt, 300), zoom: b.zoom !== false };
    case "video": {
      const start = typeof b.start === "number" && b.start >= 0 && b.start < 86400 ? Math.floor(b.start) : null;
      return { id, type: "video", url: safeUrl(b.url) ?? "", start, caption: str(b.caption, 300) };
    }
    case "code": return {
      id, type: "code", code: str(b.code, 40000), filename: str(b.filename, 120),
      lang: CODE_LANGS.some((l) => l.value === b.lang) ? String(b.lang) : "plaintext",
    };
    case "file": {
      const path = typeof b.path === "string" && /^modules\/[0-9a-f-]{36}\/[^/]{1,200}$/.test(b.path) ? b.path : "";
      return { id, type: "file", path, name: str(b.name, 200), size: typeof b.size === "number" ? Math.max(0, Math.floor(b.size)) : 0, note: str(b.note, 300) };
    }
    case "link": return { id, type: "link", url: safeUrl(b.url) ?? "", title: str(b.title, 200), note: str(b.note, 400) };
    case "divider": return { id, type: "divider" };
    case "layout": {
      if (layer >= MAX_LAYERS) return null;
      const cells = (Array.isArray(b.cells) ? b.cells : []).slice(0, MAX_CELLS).map((c): Cell => {
        const x = (c && typeof c === "object" ? c : {}) as Record<string, unknown>;
        return {
          id: cleanId(x.id, "c"), g: cellShare(x.g),
          blocks: (Array.isArray(x.blocks) ? x.blocks : []).slice(0, 50).map((y) => cleanBlock(y, layer + 1)).filter((y): y is Block => !!y && (y.type === "layout" || CELL_TYPES.includes(y.type))),
        };
      });
      // Without sections, its structure is still to be picked.
      return { id, type: "layout", dir: layDir(b.dir), cells };
    }
    case "quiz": {
      const seen = new Set<string>();
      const questions = (Array.isArray(b.questions) ? b.questions : []).slice(0, 100)
        .map((q) => cleanQuestion(q, seen)).filter(Boolean) as Question[];
      const pass = Number(b.pass_pct);
      const draw = Number(b.draw);
      return {
        id, type: "quiz", title: str(b.title, 140), mode: b.mode === "practice" ? "practice" : "graded",
        pass_pct: Number.isFinite(pass) && pass >= 1 && pass <= 100 ? Math.round(pass) : 80,
        draw: Number.isFinite(draw) && draw >= 1 && draw < questions.length ? Math.floor(draw) : null,
        shuffle: b.shuffle !== false,
        max_attempts: Number.isFinite(Number(b.max_attempts)) && Number(b.max_attempts) >= 1 && Number(b.max_attempts) <= 50 ? Math.floor(Number(b.max_attempts)) : null,
        questions,
      };
    }
    case "check": return { id, type: "check", question: cleanQuestion(b.question, new Set()) ?? newQuestion("single") };
    case "task": return {
      id, type: "task", title: str(b.title, 140), instructions: cleanRich(b.instructions) ?? emptyDoc(),
      evidence: EVIDENCE_MODES.some((e) => e.value === b.evidence) ? (b.evidence as EvidenceMode) : "optional",
    };
    case "embed": return {
      id, type: "embed",
      module_id: typeof b.module_id === "string" && /^[0-9a-f-]{36}$/i.test(b.module_id) ? b.module_id : "",
      section_id: typeof b.section_id === "string" && ID.test(b.section_id) ? b.section_id : "",
    };
    default: return null;
  }
}

export function cleanDraft(v: unknown, moduleId?: string): Draft {
  const d = (v && typeof v === "object" ? v : {}) as { meta?: Record<string, unknown>; sections?: unknown[] };
  const m = d.meta ?? {};
  const areas = (Array.isArray(m.areas) ? m.areas : []).filter((a): a is string => typeof a === "string" && /^[a-z_]{2,40}$/.test(a));
  const est = Number(m.est_minutes);
  const meta: Meta = {
    title: str(m.title, 140).trim() || "Untitled module",
    summary: str(m.summary, 600),
    areas: Array.from(new Set(areas)).slice(0, 8),
    level: LEVELS.some((l) => l.value === m.level) ? (m.level as Level) : "intro",
    est_minutes: Number.isFinite(est) && est >= 1 && est <= 600 ? Math.round(est) : null,
    tags: Array.from(new Set((Array.isArray(m.tags) ? m.tags : []).map((t) => str(t, 40).trim().toLowerCase()).filter(Boolean))).slice(0, 12),
    prereqs: (Array.isArray(m.prereqs) ? m.prereqs : [])
      .filter((p): p is string => typeof p === "string" && /^[0-9a-f-]{36}$/i.test(p) && p !== moduleId).slice(0, 10),
    prereq_mode: m.prereq_mode === "hard" ? "hard" : "soft",
    cover: cleanSrc(m.cover),
  };
  const seen = new Set<string>();
  const sections = (Array.isArray(d.sections) ? d.sections : []).slice(0, 60).map((s) => {
    const x = (s && typeof s === "object" ? s : {}) as { id?: unknown; title?: unknown; blocks?: unknown[] };
    let id = cleanId(x.id, "s");
    while (seen.has(id)) id = newId("s");
    seen.add(id);
    return {
      id,
      title: str(x.title, 140).trim() || "Untitled section",
      blocks: (Array.isArray(x.blocks) ? x.blocks : []).slice(0, 200).map((y) => cleanBlock(y)).filter(Boolean) as Block[],
    };
  });
  return { meta, sections };
}

/** Plain text of a rich node (for search snippets and empty checks). */
export function richText(n: RichNode | undefined): string {
  if (!n) return "";
  if (n.type === "text") return n.text ?? "";
  return (n.content ?? []).map(richText).join(n.type === "doc" ? "\n" : " ");
}

// ------------------------------------------------------------------ rights (mirror the SQL helpers)

export interface TrnContext {
  me: Member;
  perms: Set<TrnPerm>;
  can: (p: TrnPerm) => boolean;
  /** Areas this member writes in (their mentor area, subteams as a Captain, extra areas). */
  areas: string[];
  /** Has linked students (parents see their progress). */
  isGuardian: boolean;
  uploadMb: number;
}

export const canWrite = (ctx: TrnContext) => ctx.can("author") || ctx.can("publish");
export const canSeeOthers = (ctx: TrnContext) => ctx.can("progress") || ctx.isGuardian;

/** Same rules as SQL trn_can_edit / trn_can_publish, for lists (the functions still decide on save). */
export function editRights(ctx: TrnContext, m: { areas: string[]; owner_id: string | null }) {
  const inArea = ctx.can("all_areas") || m.areas.some((a) => ctx.areas.includes(a));
  return {
    edit: ctx.can("author") && (inArea || m.owner_id === ctx.me.id),
    publish: ctx.can("publish") && inArea,
  };
}

/** Areas this member may pick for a new module. */
export function writableAreas(ctx: TrnContext, all: { value: string; label: string }[]) {
  return ctx.can("all_areas") ? all : all.filter((a) => ctx.areas.includes(a.value));
}

// ------------------------------------------------------------------ tracks and assignments (v2)

export interface TrackRow {
  id: string; slug: string; title: string; summary: string | null; areas: string[]; sequential: boolean;
  status: "draft" | "published" | "archived"; created_by: string | null; updated_at: string; badge_id: string | null;
}
export interface TrackItem { track_id: string; module_id: string; position: number; required: boolean }

export const COHORTS = [
  { value: "all_students", label: "All students" },
  { value: "new_students", label: "New students (joined the portal in the last 6 months)" },
  { value: "student_leaders", label: "Captains and Sub-Team Leads" },
  { value: "mentors", label: "Mentors" },
] as const;

/** Status of each module in a track for one learner: done, open, or locked behind an earlier required module. */
export function trackSteps(items: TrackItem[], sequential: boolean, status: (moduleId: string) => string | undefined) {
  let blocked: string | null = null;
  return items.slice().sort((a, b) => a.position - b.position).map((i) => {
    const st = status(i.module_id);
    const locked = sequential && blocked !== null;
    if (i.required && st !== "completed" && blocked === null) blocked = i.module_id;
    return { ...i, status: st ?? "not_started", locked, blockedBy: locked ? blocked : null };
  });
}

// ------------------------------------------------------------------ badges (v3)

export const BADGE_ICONS: { value: string; emoji: string; label: string }[] = [
  { value: "star", emoji: "⭐", label: "Star" },
  { value: "shield", emoji: "🛡️", label: "Shield" },
  { value: "hardhat", emoji: "⛑️", label: "Safety" },
  { value: "gear", emoji: "⚙️", label: "Gear" },
  { value: "wrench", emoji: "🔧", label: "Wrench" },
  { value: "toolbox", emoji: "🧰", label: "Toolbox" },
  { value: "plug", emoji: "🔌", label: "Electrical" },
  { value: "laptop", emoji: "💻", label: "Code" },
  { value: "robot", emoji: "🤖", label: "Robot" },
  { value: "flag", emoji: "🏁", label: "Drive" },
  { value: "camera", emoji: "🎥", label: "Media" },
  { value: "briefcase", emoji: "💼", label: "Business" },
  { value: "trophy", emoji: "🏆", label: "Trophy" },
  { value: "rocket", emoji: "🚀", label: "Rocket" },
  { value: "grad", emoji: "🎓", label: "Graduate" },
  { value: "fire", emoji: "🔥", label: "Fire" },
];
export const badgeEmoji = (icon: string) => BADGE_ICONS.find((b) => b.value === icon)?.emoji ?? "⭐";

export interface BadgeRow { id: string; name: string; description: string | null; icon: string; color: string; valid_days: number | null; created_at: string }
export interface MemberBadge {
  member_id: string; badge_id: string; awarded_at: string; awarded_by: string | null;
  source: "track" | "manual"; track_id: string | null; expires_at: string | null; note: string | null;
}
export const badgeExpired = (mb: Pick<MemberBadge, "expires_at">) => !!mb.expires_at && Date.parse(mb.expires_at) < Date.now();

/** Has this time passed (optionally: will it within `days`)? Kept out of components for the purity lint. */
export const isPast = (iso: string | null | undefined, days = 0) => !!iso && Date.parse(iso) < Date.now() + days * 86400000;
