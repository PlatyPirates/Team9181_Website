// Documentation: names, badges and types shared by the pages and the server. The rules for who sees and
// edits what are in the database (supabase/migrations/0084_documentation.sql and 0086_documentation_more.sql).
import { videoEmbed } from "@/lib/training";

export const DOC_PERMS = ["open_app", "write", "check", "organize_subteam", "place", "organize", "folders", "website", "manage_permissions"] as const;
export type DocPerm = (typeof DOC_PERMS)[number];

export type DocKind = "drive" | "page" | "link" | "media" | "training";
export const TYPES = { howto: "How-to", reference: "Reference", notebook: "Notebook entry", decision: "Decision", notes: "Meeting notes", form: "Form", log: "Captain's Log" } as const;
export const SECTIONS = { robot: "Robot", competition: "Competition", outreach: "Outreach", offseason: "Offseason", code: "Code", cad: "CAD", notebook: "Docs and notebook", other: "Other" } as const;
export const AUDIENCES = { everyone: "Everyone", staff: "Mentors and Leads", leads: "Leads only", people: "Only people I pick" } as const;
export type Audience = keyof typeof AUDIENCES;
export const FEEDS = { docs: "Docs", media: "Media tab", logos: "Logos" } as const;
export const KINDS = { page: "Portal page", google: "Google file", file: "Other file", link: "Web link", training: "Training" } as const;
export const DOC_BUCKET = "documentation";

export const label = (map: Record<string, string>, k: string | null | undefined): string => (k ? map[k] ?? k : "");
export const seasonLabel = (s: number | null | undefined): string => (s == null ? "" : s === 0 ? "Every season" : String(s));

/** The colored badge that says what a doc is. */
export function badgeOf(d: { kind: string; mime?: string | null; name?: string | null }): { text: string; color: string } {
  const m = d.mime ?? "", ext = /\.([a-z0-9]{1,6})$/i.exec(d.name ?? "")?.[1]?.toLowerCase() ?? "";
  if (d.kind === "page") return { text: "PAGE", color: "#6b1e2a" };
  if (d.kind === "link") return { text: "LINK", color: "#475569" };
  if (d.kind === "training" && !d.name) return { text: "LESSON", color: "#0f766e" };
  if (m.startsWith("image/")) return { text: "PHOTO", color: "#be185d" };
  if (m.startsWith("video/")) return { text: "VIDEO", color: "#be185d" };
  if (m.endsWith(".document") || ["doc", "docx", "odt", "rtf"].includes(ext)) return { text: "DOC", color: "#1d4ed8" };
  if (m.endsWith(".spreadsheet") || m.includes("spreadsheetml") || ["xls", "xlsx", "csv", "ods"].includes(ext)) return { text: "SHEET", color: "#15803d" };
  if (m.endsWith(".presentation") || m.includes("presentationml") || ["ppt", "pptx", "odp"].includes(ext)) return { text: "SLIDES", color: "#a16207" };
  if (m.endsWith(".form")) return { text: "FORM", color: "#7c3aed" };
  if (m === "application/pdf" || ext === "pdf") return { text: "PDF", color: "#b91c1c" };
  if (["step", "stp", "stl", "sldprt", "sldasm", "slddrw", "dxf", "dwg", "f3d", "f3z", "iges", "igs", "x_t", "3mf", "obj"].includes(ext)) return { text: "CAD", color: "#0f766e" };
  if (["zip", "7z", "rar", "gz"].includes(ext)) return { text: "ZIP", color: "#475569" };
  return { text: (ext || "file").slice(0, 5).toUpperCase(), color: "#475569" };
}

const GOOGLE_APP: Record<string, string> = {
  "application/vnd.google-apps.document": "document", "application/vnd.google-apps.spreadsheet": "spreadsheets", "application/vnd.google-apps.presentation": "presentation",
};
/** Where a Drive file is shown inside the page. `edit` is null unless Google can edit it. */
export function driveFrames(driveId: string, mime: string | null): { view: string; edit: string | null; open: string } {
  const app = GOOGLE_APP[mime ?? ""], id = encodeURIComponent(driveId);
  if (app) return { view: `https://docs.google.com/${app}/d/${id}/preview`, edit: `https://docs.google.com/${app}/d/${id}/edit`, open: `https://docs.google.com/${app}/d/${id}/edit` };
  return { view: `https://drive.google.com/file/d/${id}/preview`, edit: null, open: `https://drive.google.com/file/d/${id}/view` };
}

/** A YouTube link as its player and its still, or null. */
export function youtube(url: unknown): { embed: string; still: string } | null {
  const embed = typeof url === "string" ? videoEmbed(url) : null, id = embed && /^https:\/\/www\.youtube-nocookie\.com\/embed\/([\w-]{6,20})\?/.exec(embed)?.[1];
  return id ? { embed: embed!, still: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` } : null;
}

export interface Topic { id: string; parent: string | null; name: string; color: string; sort: number; n: number }
export interface Person { id: string; name: string; role: string }
export interface EventRef { id: string; title: string; at: string; type: string | null }
export interface Boot {
  me: string; perms: DocPerm[]; /** May mark photos OK to share (a Team Events permission). */ share: boolean; subteams: string[] | null; topics: Topic[]; total: number; seasons: number[]; tags: string[]; people: Person[]; inbox: number;
  /** At least one Drive folder is turned on. */ watching: boolean;
}
export interface DocRow {
  id: string; code: string; kind: DocKind; mime: string | null; title: string; name: string | null; summary: string | null; type: string | null; season: number | null; subteam: string | null;
  url: string | null; drive: string | null; topics: string[]; owner: string | null; changed: string; by: string | null; checked: string | null; check_by: string | null; replaced: boolean; pinned: boolean; star: boolean;
  /** Training: the lesson, and the file's path when it's one of the lesson's files. */ lesson?: { slug: string; title: string; path: string | null; /** Its id under /api/files, once it's in Drive. */ file: string | null } | null;
  /** Notebook entries: the day the work was done, when someone set it. */ day?: string | null;
  /** Search only: the matching sentence, with ⟦ ⟧ around the words that matched. */ hit?: string | null;
}
export interface DocList { total: number; /** Nothing had every word, so these have some of them. */ loose: boolean; rows: DocRow[]; facets: Record<"season" | "type" | "kind" | "subteam", Record<string, number>>; photos: number }
export interface Photo {
  id: string; code: string; title: string; name: string | null; mime: string | null; thumb: string | null; taken: string | null; seconds: number | null; share: boolean; site: boolean; season: number | null; place: string; event: EventRef | null;
}
export interface PhotoList { total: number; rows: Photo[]; seasons: number[]; tags: string[]; events: EventRef[] }
export interface DocFull extends DocRow, Omit<Photo, keyof DocRow> {
  tags: string[]; aliases: string[]; owner_id: string | null; audience: Audience | null; people: string[]; folder_audience: Audience | null; folder: string | null; section: string | null; size: number | null; width: number | null; height: number | null;
  checked_by: string | null; created: string; created_by: string | null; mine: boolean; replaced_by: { code: string; title: string } | null; share_by: string | null; site_by: string | null; site_at: string | null; site_blocked: boolean;
  albums: { id: string; name: string }[]; also: number; has_text: boolean; body: Rich | null; version: number | null;
  can: { edit: boolean; check: boolean; site: boolean; share: boolean; people: boolean };
}
/** A notebook entry with everything the list and the PDF draw. */
export interface Entry extends DocRow { on: string; author: string | null; body: Rich | null }
export interface NotebookData { season: number; month: string | null; seasons: number[]; subteams: string[]; total: number; months: { m: string; n: number }[]; rows: Entry[] }
export interface Wanted { id: string; q: string; at: string; n: number; who: string[]; searched: number; task: number | null }
/** Where a doc can be attached: a task, a training module, a part or a team event. */
export const USE_APPS = { task: { name: "Task", href: (k: string) => `/portal/tasks/t/${k}` }, training: { name: "Training", href: (k: string) => `/portal/training/m/${k}` }, part: { name: "Part", href: (k: string) => `/portal/inventory/p/${encodeURIComponent(k)}` }, event: { name: "Event", href: (k: string) => `/portal/events/${k}` } } as const;
export type UseApp = keyof typeof USE_APPS;
export interface Use { app: UseApp; key: string; title: string }

export interface Album { id: string; name: string; mine: boolean; by: string | null; n: number; thumbs: string[] }

/** What the page editor saves (Tiptap's JSON). Only the kinds DocBody draws ever reach the screen. */
export interface Rich { type: string; text?: string; attrs?: Record<string, unknown>; marks?: { type: string; attrs?: Record<string, unknown> }[]; content?: Rich[] }

export const docHref = (code: string) => `/portal/documentation/d/${code}`;
/** Where a doc opens from a list. A lesson opens in Training. */
export const rowHref = (d: DocRow) => (d.lesson && !d.lesson.path ? lessonHref(d.lesson.slug) : docHref(d.code));
export const lessonHref = (slug: string) => `/portal/training/m/${slug}`;
/** The short address on QR labels. It always points at the public site's address, whichever copy of the site prints it. */
export const shortUrl = (code: string) => `${(process.env.NEXT_PUBLIC_SITE_URL || "https://www.team9181.org").replace(/\/$/, "")}/d/${code}`;
export const isUuid = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
export const safeHref = (h: unknown): string | null => (typeof h === "string" && (/^(https?:|mailto:)/i.test(h) || /^\/portal\//.test(h)) ? h : null);

/** "Not checked since Jan 2026" and friends. Null when there's nothing to say, as with a Drive file nobody has checked. */
export function checkState(d: Pick<DocRow, "kind" | "checked" | "check_by" | "changed" | "replaced">, today = new Date()): { tone: "ok" | "wait" | "old"; text: string } | null {
  if (d.replaced) return { tone: "old", text: "Replaced" };
  const due = d.check_by && d.check_by < today.toISOString().slice(0, 10);
  if (d.checked && due) return { tone: "old", text: `Not checked since ${new Date(d.checked).toLocaleDateString("en-US", { month: "short", year: "numeric" })}` };
  if (due) return { tone: "old", text: "Past its check-by date" };
  if (d.checked) return Date.parse(d.changed) > Date.parse(d.checked) + 60_000 ? { tone: "wait", text: "Changed since it was checked" } : { tone: "ok", text: "Checked" };
  return d.kind === "page" ? { tone: "wait", text: "Not checked yet" } : null;
}

export function ago(iso: string, now = new Date()): string {
  const t = new Date(iso), days = Math.round((new Date(now.toDateString()).getTime() - new Date(t.toDateString()).getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return t.toLocaleDateString("en-US", { weekday: "long" });
  return t.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(t.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
}

/** "Leo T.", for anything that leaves the team. "Ms. Lee" stays as it is. */
export const shortName = (n: string | null | undefined): string => { const p = (n ?? "").trim().split(/\s+/).filter(Boolean); return p.length > 1 && !p[0]!.endsWith(".") ? `${p[0]} ${p.at(-1)![0]!.toUpperCase()}.` : p.join(" "); };
/** Today in the browser's own time zone, as 2026-12-26. */
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

/** The FRC season a day belongs to: fall counts toward next year's season. */
export const seasonNow = (d = new Date()) => d.getFullYear() + (d.getMonth() >= 7 ? 1 : 0);
