// The public season pages: shapes and small helpers, used by the public pages and by Documentation's Website page.
// The rules for what is public are in supabase/migrations/0091_season_pages.sql.
import type { Rich } from "@/lib/docs";

export const SITE_TAG = "season-pages";

export interface Stop { name: string; /** Shown as written, such as "March 14 to 16". */ when: string; /** The first day, for the ship on the log. */ date: string; note: string }
export interface Listed { name: string; when: string; note: string }
/** What people type for a season. Everything is optional, so a draft can be saved half done. */
export interface SeasonDraft {
  robot?: string; game?: string; blurb?: string; /** The short line on the Seasons page, and its little tag. */ card?: string; tag?: string;
  hero?: { media: string } | { src: string } | null;
  stats?: { n: string; label: string }[]; awards?: string[]; links?: { label: string; url: string }[]; stops?: Stop[];
  game_text?: string; game_video?: string;
  outreach_text?: string; outreach?: Listed[]; offseason_text?: string; offseason?: Listed[]; docs_text?: string;
  /** Sections switched off. */ off?: string[];
}
export const SECTIONS_ON_PAGE = { voyage: "Voyage", game: "The game", log: "Captain's Log", photos: "Photos and video", outreach: "Outreach", offseason: "Offseason", docs: "Docs and notebook" } as const;
export type PageSection = keyof typeof SECTIONS_ON_PAGE;
export const isOn = (p: SeasonDraft, s: PageSection) => !p.off?.includes(s);

/** Where a photo or video on the site comes from. */
export interface MediaRef { k: "item" | "file"; v: string; video: boolean; /** The video's shared copy in Drive. */ play: string | null; /** Not approved yet, so only a preview shows it. */ draft: boolean }
export type MediaMap = Record<string, MediaRef>;
export interface SiteItem {
  id: string; code: string; kind: "page" | "drive" | "link" | "media"; type: string | null; section: string | null; title: string; summary: string | null; day: string | null; subteam: string | null; url: string | null;
  mime: string | null; name: string | null; seconds: number | null; titled: boolean; v: string; event: string | null; /** Log entries: the first photo. */ pic?: string | null;
}
export interface SitePage extends SiteItem { body: Rich | null; media: MediaMap }
export interface SeasonData { year: number; page: SeasonDraft; log: SiteItem[]; photos: SiteItem[]; docs: SiteItem[]; media: MediaMap; others: { year: number; game: string | null }[] }
export interface SeasonCard { year: number; page: SeasonDraft; media: MediaMap }

/** The address of a photo or a video's still. The small one is for cards and grids. */
export const mediaSrc = (id: string, m: MediaRef, small = false) => (m.draft ? `/api/documentation/${m.k === "file" ? "file" : "media"}/${id}${small && m.k === "item" ? "?s=400" : ""}` : `/api/site/${m.k}/${id}?v=${encodeURIComponent(m.v)}${small ? "&s=800" : ""}`);
export function heroSrc(p: SeasonDraft, media: MediaMap, small = false): string | null {
  const h = p.hero;
  if (h && "src" in h) return /^\/[\w./-]+\.(jpe?g|png|webp)$/i.test(h.src) ? h.src : null;
  return h && "media" in h && media[h.media] ? mediaSrc(h.media, media[h.media], small) : null;
}

const day = (s: string) => new Date(`${s.slice(0, 10)}T12:00:00Z`);
export const isDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d\d-\d\d/.test(s) && !Number.isNaN(day(s).getTime());
export const longDay = (s: string) => day(s).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
export const shortDay = (s: string) => day(s).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
/** "Day 38" counts from kickoff, the first stop with a date. Before that, or without one, it's the date. */
export function dayLabel(p: SeasonDraft, s: string | null): string {
  if (!isDay(s)) return "";
  const first = p.stops?.find((x) => isDay(x.date))?.date, n = first ? Math.round((day(s).getTime() - day(first).getTime()) / 86_400_000) + 1 : 0;
  return n > 0 && n < 400 ? `Day ${n}` : shortDay(s);
}
export const web = (u: unknown): string | null => (typeof u === "string" && /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(u) ? u : null);
export const slugOf = (title: string, code: string) => `${title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "") || "entry"}-${code}`;
export const codeOf = (slug: string) => slug.split("-").pop() ?? "";
export const logHref = (y: number, i: { title: string; code: string }) => `/seasons/${y}/log/${slugOf(i.title, i.code)}`;
export const docHrefPublic = (y: number, i: SiteItem) => (i.kind === "page" ? `/seasons/${y}/docs/${slugOf(i.title, i.code)}` : i.kind === "link" ? web(i.url) : `/api/site/item/${i.id}?v=${encodeURIComponent(i.v)}`);
/** A photo's name, unless it's only what the camera called it. */
export const caption = (i: SiteItem) => (i.titled || !/^(img|dsc|pxl|mvi|vid|image|photo|screenshot|\d)[\w\s().-]*$/i.test(i.title) ? i.title : i.event ?? "");
