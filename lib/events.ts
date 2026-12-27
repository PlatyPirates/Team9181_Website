// Team Events: shared types and helpers (safe for client and server).
import { DateTime } from "luxon";

export const EVT_PERMS = [
  "use", "pitch", "see_private", "impact", "create", "approve_pitches", "check_in", "share_media",
  "edit_any", "export", "settings", "manage_permissions",
] as const;
export type EvtPerm = (typeof EVT_PERMS)[number];

export interface EvtContext {
  me: import("@/lib/auth").Member;
  perms: Set<EvtPerm>;
  can: (p: EvtPerm) => boolean;
  /** Linked students (for parents). */
  students: { id: string; name: string }[];
}

/** Permission grid columns: the shared role keys with Team Captains split out. */
export const EVT_ROLE_KEYS = [
  { key: "student", label: "Student" },
  { key: "student_leader", label: "Sub-team lead" },
  { key: "team_captain", label: "Team captain" },
  { key: "mentor", label: "Mentor" },
  { key: "mentor_business", label: "Business mentor" },
  { key: "parent", label: "Parent only" },
  { key: "lead", label: "Lead" },
  { key: "lead_finance", label: "Finance lead" },
  { key: "team_admin", label: "Team Admin" },
] as const;
/** Competition has one more column: what the Drive Team badge adds to someone's role. */
export const SCT_ROLE_KEYS = [...EVT_ROLE_KEYS.slice(0, 3), { key: "drive_team", label: "+ Drive Team badge" }, ...EVT_ROLE_KEYS.slice(3)];
export type EvtRoleKey = (typeof EVT_ROLE_KEYS)[number]["key"];

/** Same mapping as SQL evt_role_key(). */
export function evtRoleKey(p: {
  role: string; lead_title?: string | null; mentor_title?: string | null; student_title?: string | null; is_team_admin?: boolean | null;
}): EvtRoleKey {
  if (p.role === "lead") return p.is_team_admin ? "team_admin" : p.lead_title === "finance" ? "lead_finance" : "lead";
  if (p.role === "mentor") return p.mentor_title === "business" ? "mentor_business" : "mentor";
  if (p.role === "student") return p.student_title === "team_captain" ? "team_captain" : p.student_title === "subteam_lead" ? "student_leader" : "student";
  return "parent";
}

export type EvtStatus = "pitch" | "declined" | "draft" | "open" | "closed" | "done" | "cancelled";
export const STATUS_LABEL: Record<EvtStatus, string> = {
  pitch: "Pitched", declined: "Declined", draft: "Draft", open: "Open for sign-up", closed: "Sign-ups closed", done: "Done", cancelled: "Cancelled",
};
export const STATUS_TONE: Record<EvtStatus, "ok" | "bad" | "warn" | "info"> = {
  pitch: "warn", declined: "bad", draft: "info", open: "ok", closed: "info", done: "ok", cancelled: "bad",
};

export type HourType = "service" | "outreach" | "competition";
export const HOUR_TYPES: { key: HourType; label: string; color: string }[] = [
  { key: "service", label: "Service", color: "#15803d" },
  { key: "outreach", label: "Outreach", color: "#c2410c" },
  { key: "competition", label: "Competition", color: "#1e40af" },
];

/** What one event's hours count as, when a Lead closes it out ("" = whatever the event type says). */
export type HoursAs = HourType | "social" | "none";
export const HOURS_AS: { key: HoursAs; label: string }[] = [
  { key: "service", label: "Service hours" },
  { key: "outreach", label: "Outreach hours" },
  { key: "competition", label: "Competition hours" },
  { key: "social", label: "Social (counts in total hours only)" },
  { key: "none", label: "Not counted, just who came" },
];

export const SCOPES = [
  { key: "everyone", label: "Everyone on the team" },
  { key: "students", label: "Students (adults join as helpers)" },
  { key: "subteam", label: "One subteam" },
  { key: "invite", label: "Invite only (organizers add people)" },
] as const;
export type Scope = (typeof SCOPES)[number]["key"];

export const AUDIENCES = ["K-5", "Middle school", "High school", "Adults", "Families", "Community groups", "Industry", "Government"] as const;

export interface EvtType {
  key: string; name: string; color: string; category_id: string | null; hour_type: HourType | null; reflection_required: boolean; sort: number; archived: boolean;
  drive_folder_id?: string | null; drive_folder_path?: string | null; folder_pattern?: string | null;
}

export interface EvtEvent {
  id: string;
  calendar_event_id: string | null;
  occurrence: string;
  type_key: string;
  status: EvtStatus;
  title: string;
  location: string | null;
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  summary: string | null;
  signup_scope: Scope;
  scope_subteam: string | null;
  needs_parent_ok: boolean;
  closes_at: string | null;
  students_per_adult: number | null;
  reflection_required: boolean;
  travel_hours: number;
  pitched_by: string | null;
  pitch_note: string | null;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  reached: number | null;
  reached_estimate: boolean;
  audience: string[];
  outcome: string | null;
  partners: string | null;
  media_links: string[];
  drive_folder_id: string | null;
  drive_folder_path: string | null;
  drive_folder_picked: boolean;
  created_by: string | null;
  created_at: string;
  done_at: string | null;
}
export const EVENT_COLS =
  "id, calendar_event_id, occurrence, type_key, status, title, location, starts_at, ends_at, all_day, summary, signup_scope, scope_subteam, needs_parent_ok, closes_at, students_per_adult, reflection_required, travel_hours, pitched_by, pitch_note, decided_by, decided_at, decision_note, reached, reached_estimate, audience, outcome, partners, media_links, drive_folder_id, drive_folder_path, drive_folder_picked, created_by, created_at, done_at";

export interface Shift { id: string; event_id: string; label: string; starts_at: string; ends_at: string; capacity: number | null; min_needed: number | null; is_default: boolean; sort: number }
export interface Role { id: string; event_id: string; name: string; capacity: number | null; badge_id: string | null; sort: number }
export interface Signup {
  id: string; event_id: string; shift_id: string; role_id: string | null; member_id: string; kind: "member" | "helper";
  status: "going" | "waitlist" | "dropped"; wait_pos: number | null; parent_ok: "not_needed" | "pending" | "ok" | "declined";
  no_show: boolean; signed_up_by: string | null; created_at: string;
}
export const SIGNUP_COLS = "id, event_id, shift_id, role_id, member_id, kind, status, wait_pos, parent_ok, no_show, signed_up_by, created_at";
export interface Checkin { event_id: string; member_id: string; in_at: string; out_at: string | null; walkup: boolean; ok_override: boolean; source: string }
export interface Media { id: string; event_id: string; drive_file_id: string; name: string; mime: string; size: number | null; web_link: string | null; uploaded_by: string | null; share_ok: boolean; created_at: string }

const TZ = "America/Chicago";

/** "Sat, Jan 10 · 9:00 AM–12:00 PM" */
export function whenLabel(startIso: string, endIso: string, allDay = false): string {
  const s = DateTime.fromISO(startIso, { zone: "utc" }).setZone(TZ);
  const e = DateTime.fromISO(endIso, { zone: "utc" }).setZone(TZ);
  if (allDay) return s.hasSame(e.minus({ days: 1 }), "day") || e <= s ? s.toFormat("ccc, LLL d") : `${s.toFormat("ccc, LLL d")} – ${e.minus({ days: 1 }).toFormat("ccc, LLL d")}`;
  if (s.hasSame(e, "day")) return `${s.toFormat("ccc, LLL d")} · ${s.toFormat("h:mm a")}–${e.toFormat("h:mm a")}`;
  return `${s.toFormat("ccc, LLL d, h:mm a")} – ${e.toFormat("ccc, LLL d, h:mm a")}`;
}
export function timeRange(startIso: string, endIso: string): string {
  const s = DateTime.fromISO(startIso, { zone: "utc" }).setZone(TZ);
  const e = DateTime.fromISO(endIso, { zone: "utc" }).setZone(TZ);
  return s.hasSame(e, "day") ? `${s.toFormat("h:mm a")}–${e.toFormat("h:mm a")}` : `${s.toFormat("LLL d h:mm a")}–${e.toFormat("LLL d h:mm a")}`;
}
export const dateBadge = (iso: string) => {
  const d = DateTime.fromISO(iso, { zone: "utc" }).setZone(TZ);
  return { mon: d.toFormat("LLL").toUpperCase(), day: d.toFormat("d"), dow: d.toFormat("ccc") };
};

/** Central wall parts for form fields. */
export function wallParts(iso: string | null | undefined): { date: string; time: string } {
  if (!iso) return { date: "", time: "" };
  const d = DateTime.fromISO(iso, { zone: "utc" }).setZone(TZ);
  return { date: d.toFormat("yyyy-MM-dd"), time: d.toFormat("HH:mm") };
}
export function fromWall(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const d = DateTime.fromISO(`${date}T${/^\d{2}:\d{2}$/.test(time) ? time : "00:00"}`, { zone: TZ });
  return d.isValid ? d.toUTC().toISO() : null;
}

/** School-year label used for Drive folders: Aug–Jul, e.g. "2026-27". */
export function schoolYear(iso: string): string {
  const d = DateTime.fromISO(iso, { zone: "utc" }).setZone(TZ);
  const y = d.month >= 8 ? d.year : d.year - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
}

export const hoursLabel = (h: number) => `${(Math.round(h * 10) / 10).toFixed(h >= 100 ? 0 : 1)} h`;
export const bytesLabel = (n: number | null | undefined) =>
  n == null ? "" : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : n < 1024 ** 3 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(2)} GB`;

/** Spots taken / capacity for a shift (members only; adult helpers are counted apart). */
export function shiftFill(shift: Shift, signups: Signup[]) {
  const going = signups.filter((s) => s.shift_id === shift.id && s.status === "going");
  const crew = going.filter((s) => s.kind === "member").length;
  const helpers = going.filter((s) => s.kind === "helper").length;
  const waiting = signups.filter((s) => s.shift_id === shift.id && s.status === "waitlist").length;
  const left = shift.capacity == null ? null : Math.max(0, shift.capacity - crew);
  return { crew, helpers, waiting, left, short: shift.min_needed != null && crew < shift.min_needed };
}

export const nowMs = () => Date.now();

/** "Fri, Jan 9, 11:59 PM" */
export const atLabel = (iso: string) => DateTime.fromISO(iso, { zone: "utc" }).setZone(TZ).toFormat("ccc, LLL d, h:mm a");

/** FRC season year: fall preseason belongs to next year's season (Aug 2026 → 2027). */
export function frcSeason(iso: string): number {
  const d = DateTime.fromISO(iso, { zone: "utc" }).setZone(TZ);
  return d.month >= 8 ? d.year + 1 : d.year;
}

export const PATTERN_TOKENS = "{season} {year} {date} {month} {title}";

/** "{season} Season/{title}" → ["2027 Season", "Mock Kick-Off"]. */
export function folderSegments(pattern: string, ev: { title: string; starts_at: string }): string[] {
  const d = DateTime.fromISO(ev.starts_at, { zone: "utc" }).setZone(TZ);
  const fill = (x: string) => x
    .replace(/\{season\}/g, String(frcSeason(ev.starts_at)))
    .replace(/\{year\}/g, d.toFormat("yyyy"))
    .replace(/\{date\}/g, d.toFormat("yyyy-MM-dd"))
    .replace(/\{month\}/g, d.toFormat("LLLL"))
    .replace(/\{title\}/g, ev.title);
  return pattern.split("/").map((x) => fill(x).replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120)).filter(Boolean);
}

export const driveFolderUrl = (id: string) => `https://drive.google.com/drive/folders/${id}`;

// ---------------------------------------------------------------------------
// Sign-up lists (bring a dish, games, run the food orders…)
// ---------------------------------------------------------------------------
export interface EvtList { id: string; event_id: string; title: string; about: string | null; guests: boolean; sort: number; opens_at: string | null; closes_at: string | null; note_required: boolean; note_prompt: string | null }
export const NOTE_PROMPT = "What are you bringing?";
export interface EvtSlot {
  id: string; list_id: string; event_id: string; label: string; about: string | null; need: number | null; take_orders: boolean;
  orders_open_at: string | null; orders_close_at: string | null; orders_note: string | null; sort: number;
}
export interface EvtClaim { id: string; slot_id: string; event_id: string; member_id: string | null; guest_name: string | null; qty: number; note: string | null; created_at: string }
export interface EvtOrder { id: string; slot_id: string; event_id: string; member_id: string | null; guest_name: string | null; body: string; created_at: string; updated_at: string }
export const CLAIM_COLS = "id, slot_id, event_id, member_id, guest_name, qty, note, created_at";
export const ORDER_COLS = "id, slot_id, event_id, member_id, guest_name, body, created_at, updated_at";

export function ordersOpen(s: Pick<EvtSlot, "take_orders" | "orders_open_at" | "orders_close_at">, now: number): boolean {
  return s.take_orders && !!s.orders_open_at && Date.parse(s.orders_open_at) <= now && (!s.orders_close_at || Date.parse(s.orders_close_at) > now);
}

/** Is a sign-up list taking sign-ups right now? */
export const listOpen = (l: Pick<EvtList, "opens_at" | "closes_at">, now: number) =>
  (!l.opens_at || Date.parse(l.opens_at) <= now) && (!l.closes_at || Date.parse(l.closes_at) > now);

// ---------------------------------------------------------------------------
// Prep docs (SirFelix 2026-12-19)
// ---------------------------------------------------------------------------
export type DocKind = "doc" | "sheet" | "slides" | "folder" | "file" | "link";
export type DocAudience = "team" | "going" | "select" | "mentors" | "leads";
/** "prep" = before the event, "after" = write-ups and files from after it. */
export type DocStage = "prep" | "after";
export interface EvtDoc {
  id: string; event_id: string; stage: DocStage; name: string; kind: DocKind; template: string | null; drive_file_id: string | null; url: string;
  about: string | null; audience: DocAudience; include_parents: boolean; others_edit: boolean; copied_from: string | null; sort: number;
  created_by: string | null; created_at: string; updated_at: string;
  share_errors: { email: string; name?: string; error: string }[]; synced_at: string | null; needs_sync: boolean;
}
export const DOC_COLS = "id, event_id, stage, name, kind, template, drive_file_id, url, about, audience, include_parents, others_edit, copied_from, sort, created_by, created_at, updated_at, share_errors, synced_at, needs_sync";
export const AUDIENCE_LABEL: Record<DocAudience, string> = {
  team: "Everyone who can see the event",
  going: "People signed up",
  select: "People I pick",
  mentors: "Mentors",
  leads: "Leads only",
};
export const DOC_ICON: Record<DocKind, string> = { doc: "📄", sheet: "📊", slides: "📽️", folder: "📁", file: "📎", link: "🔗" };
export interface LibraryDoc {
  id: string; event_id: string; event_title: string; event_starts: string; type_key: string;
  name: string; kind: DocKind; url: string; drive_file_id: string | null; about: string | null; same_type: boolean;
}
