// Training app: shared types, labels and the draft sanitizer (client + server).
// Module content is JSON: { meta, sections: [{ id, title, blocks: [...] }] }.
// See supabase/migrations/0025_training.sql.
import { MENTOR_TITLES } from "@/lib/roles";
import type { Member } from "@/lib/auth";

export const TRN_PERMS = [
  "take", "progress", "author", "publish", "all_areas", "manage_areas", "settings", "manage_permissions",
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

export type Block =
  | { id: string; type: "heading"; level: 2 | 3; text: string }
  | { id: string; type: "text"; doc: RichNode }
  | { id: string; type: "callout"; tone: CalloutTone; doc: RichNode }
  | { id: string; type: "image"; src: ImageSrc | null; caption: string; alt: string; zoom: boolean }
  | { id: string; type: "video"; url: string; start: number | null; caption: string }
  | { id: string; type: "code"; lang: string; code: string; filename: string }
  | { id: string; type: "file"; path: string; name: string; size: number; note: string }
  | { id: string; type: "link"; url: string; title: string; note: string }
  | { id: string; type: "divider" };

export type BlockType = Block["type"];

export const BLOCK_TYPES: { type: BlockType; label: string; hint: string }[] = [
  { type: "text", label: "Text", hint: "Paragraphs, lists, links" },
  { type: "heading", label: "Heading", hint: "A title inside the section" },
  { type: "callout", label: "Callout", hint: "Tip, note, warning or safety box" },
  { type: "image", label: "Image", hint: "Upload or link a picture" },
  { type: "video", label: "Video", hint: "YouTube or Vimeo" },
  { type: "code", label: "Code", hint: "Highlighted code with a copy button" },
  { type: "file", label: "File", hint: "PDF, CAD, slides to download" },
  { type: "link", label: "Link", hint: "A resource on another site" },
  { type: "divider", label: "Divider", hint: "A line between parts" },
];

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
}
export const MODULE_COLS =
  "id, slug, title, summary, cover, areas, level, est_minutes, tags, prereqs, prereq_mode, status, published_version_id, published_at, published_by, review_requested_by, review_requested_at, review_note, owner_id, created_at";

export interface ProgressRow {
  member_id: string;
  module_id: string;
  version_id: string | null;
  status: "in_progress" | "completed";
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
  }
}

/** Every Storage path the content points at (to sign them in one call). */
export function uploadPaths(sections: Section[], cover?: ImageSrc | null): string[] {
  const out: string[] = [];
  if (cover?.kind === "upload") out.push(cover.path);
  for (const s of sections) for (const b of s.blocks) {
    if (b.type === "image" && b.src?.kind === "upload") out.push(b.src.path);
    if (b.type === "file" && b.path) out.push(b.path);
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

/** YouTube / Vimeo link → privacy-friendly embed URL, or null. */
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
  return null;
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

function cleanBlock(v: unknown): Block | null {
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
      blocks: (Array.isArray(x.blocks) ? x.blocks : []).slice(0, 200).map(cleanBlock).filter(Boolean) as Block[],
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
