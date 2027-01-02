// Attendance: shared types and small helpers (safe for client and server).
import type { Member } from "@/lib/auth";
import type { AvatarConfig } from "@/lib/profile";

export const ATT_PERMS = [
  "use", "hide_board", "see_history", "meeting_times", "approve", "approve_hours", "check_others", "run_kiosk", "metrics", "edit_sessions", "settings", "manage_permissions",
] as const;
export type AttPerm = (typeof ATT_PERMS)[number];

export const TZ = "America/Chicago";

export interface AttContext {
  me: Member;
  perms: Set<AttPerm>;
  can: (p: AttPerm) => boolean;
  /** Has linked students (parents see their hours). */
  students: { id: string; name: string }[];
}

export interface DeckRow {
  session_id: string;
  member_id: string;
  name: string;
  short_name: string;
  role: string;
  subteams: string[];
  avatar_config: AvatarConfig | null;
  started_at: string;
  online: boolean;
  source: string;
  kind: "meeting" | "tracked";
}

export interface SessionRow {
  id: string;
  member_id: string;
  started_at: string;
  ended_at: string | null;
  source: "app" | "kiosk" | "kiosk_search" | "mentor" | "fix" | "lead" | "event";
  online: boolean;
  auto_closed: boolean;
  excluded: boolean;
  exclude_reason: string | null;
  created_by: string | null;
  kind: "meeting" | "tracked" | "event";
  note: string | null;
  /** Team Events: the event and its hour type (service, outreach, competition). */
  team_event_id?: string | null;
  hour_type?: string | null;
  photo_path: string | null;
  review: "needs_note" | "pending" | "approved" | "declined" | null;
  review_note: string | null;
}
export const SESSION_COLS = "id, member_id, started_at, ended_at, source, online, auto_closed, excluded, exclude_reason, created_by, kind, note, photo_path, review, review_note, team_event_id, hour_type";

/** Does this session's time count (meeting check-ins, and tracked hours once approved)? */
export const counts = (s: { excluded: boolean; kind?: string; review?: string | null }) =>
  !s.excluded && (s.kind !== "tracked" || s.review === "approved");

export const REVIEW_LABEL: Record<string, string> = {
  needs_note: "needs a write-up", pending: "waiting for approval", approved: "approved", declined: "declined",
};

/** The meeting check-in window for the signed-in member (att_my_window). */
export interface MeetingWindow {
  open: boolean; event_id: string; title: string; starts_at: string; ends_at: string; opens_at: string; closes_at: string;
}

export interface FixRow {
  id: string;
  member_id: string;
  session_id: string | null;
  kind: "in" | "out" | "edit" | "missing" | "delete";
  want_started_at: string | null;
  want_ended_at: string | null;
  reason: string;
  status: "pending" | "approved" | "declined" | "cancelled";
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
  /** From 0040 (select "*" to get them): linked meeting and who asked (a mentor, for delete requests). */
  meeting_event_id?: string | null;
  meeting_start?: string | null;
  requested_by?: string | null;
  /** From 0048: what was done, on a new time entry. */
  description?: string | null;
  /** From 0103. */
  updated_at?: string;
}
export const FIX_COLS = "id, member_id, session_id, kind, want_started_at, want_ended_at, reason, status, decided_by, decided_at, decision_note, created_at";

export interface Settings {
  student_kiosk_only: boolean;
  online_rate: number;
  auto_close_hours: number;
  /** When forgotten check-outs are closed (0120), in hours after midnight of the day they started: 23 = 11 PM, 26 = 2 AM the next day. */
  close_students: number;
  /** Same for mentors and everyone else who isn't a student. null = never. */
  close_adults: number | null;
  fix_days: number;
  max_session_hours: number;
  auto_approve_minutes: number;
  qr_seconds: number;
  search_mode: "off" | "on" | "pin";
  search_needs_mentor: boolean;
  meeting_categories: string[];
  checkin_before_minutes: number;
  student_cutoff_minutes: number;
  track_photo: "off" | "optional" | "required";
  hours_format: HoursFormat;
  /** The big screen after a check-in or check-out (0131). */
  celebrate: Celebrate;
  /** The Attendance home shows the current season's leaderboard (0105). */
  home_season: boolean;
  /** Auto check-in and check-out by QR scan (0102). Members also choose for themselves. */
  auto_scan: boolean;
  auto_in_before: number;
  auto_in_after: number;
  auto_out_before: number;
}
/** The choices for close_students and close_adults: 8 PM to 6 AM the next day. */
export const CLOSE_TIMES = Array.from({ length: 11 }, (_, i) => {
  const at = 20 + i;
  return { at, label: at < 24 ? `${at - 12} PM` : at === 24 ? "Midnight" : `${at - 24} AM the next day` };
});
/** The big screen after a check-in or check-out: platypus and confetti, a check mark with some sparks, just a check mark, or none. */
export type Celebrate = "fun" | "medium" | "minimal" | "off";
/** How hours are shown (Lead settings): "d2" = "12.25 h" (d0–d3 = decimal places), "hm" = "12h 15m". */
export type HoursFormat = "hm" | "d0" | "d1" | "d2" | "d3";
export const SETTINGS_COLS =
  "student_kiosk_only, online_rate, auto_close_hours, fix_days, max_session_hours, auto_approve_minutes, qr_seconds, search_mode, search_needs_mentor, meeting_categories, checkin_before_minutes, student_cutoff_minutes, track_photo, hours_format, hours_decimals";

export interface Season { id: string; name: string; starts_on: string; ends_on: string | null }

export interface Meeting {
  eventId: string;
  /** Occurrence key stored on away notices (the occurrence's original start, or the start of a one-off). */
  key: string;
  title: string;
  start: string;
  end: string;
  location: string | null;
}

export const AWAY_KINDS = [
  { key: "away", label: "Not coming" },
  { key: "late", label: "Arriving late" },
  { key: "early", label: "Leaving early" },
  { key: "online", label: "Joining online" },
] as const;
export type AwayKind = (typeof AWAY_KINDS)[number]["key"];
export const awayLabel = (k: string) => AWAY_KINDS.find((a) => a.key === k)?.label ?? k;

export const SOURCE_LABEL: Record<string, string> = {
  app: "App", kiosk: "Kiosk scan", kiosk_search: "Kiosk name search", mentor: "By a mentor", fix: "Approved fix", lead: "Added by a Lead", event: "Team event",
};

// ------------------------------------------------------------------ time

/** Today's date in Chicago, YYYY-MM-DD. */
export function todayYmd(now = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: TZ });
}

export function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "3:42 PM" in Chicago. */
export function clock(iso: string | null | undefined): string {
  if (!iso) return "–";
  return new Date(iso).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
}

/** "Tue, Dec 8" in Chicago. */
export function dayLabel(iso: string | null | undefined, opts: { year?: boolean } = {}): string {
  if (!iso) return "–";
  return new Date(iso).toLocaleDateString("en-US", {
    timeZone: TZ, weekday: "short", month: "short", day: "numeric", ...(opts.year ? { year: "numeric" } : {}),
  });
}

/** Same for a YYYY-MM-DD date. */
export function ymdLabel(ymd: string): string {
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
}

/** 1:18:42 */
export function stopwatch(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** 2h 41m */
/** A length of time. "hm" (default): "45m" / "1h 05m". "d2": "1.08 h". */
export function duration(ms: number, fmt: HoursFormat = "hm"): string {
  if (fmt !== "hm") return hours(Math.max(0, ms) / 3600000, fmt);
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

/** A number of hours. "d2" (default): "12.25 h". "hm": "12h 15m". */
export function hours(n: number | string | null | undefined, fmt: HoursFormat = "d2"): string {
  const v = Number(n ?? 0);
  if (fmt === "hm") {
    const m = Math.round(v * 60);
    const h = Math.floor(m / 60);
    return h ? `${h.toLocaleString("en-US")}h ${String(m % 60).padStart(2, "0")}m` : `${m}m`;
  }
  const digits = Number(fmt.slice(1)) || 0;
  return `${v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })} h`;
}

/** Session length in hours (open sessions up to now). */
export function sessionHours(s: Pick<SessionRow, "started_at" | "ended_at">, now = Date.now()): number {
  return (Date.parse(s.ended_at ?? new Date(now).toISOString()) - Date.parse(s.started_at)) / 3600000;
}

/** Chicago wall time "YYYY-MM-DDTHH:mm" for <input type="datetime-local">. */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(d).map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/** Inverse of toLocalInput: Chicago wall time → ISO instant. */
export function fromLocalInput(v: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(v.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  // Guess with the offset at that moment, then correct once (handles DST).
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const offset = (t: number) => {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" })
        .formatToParts(new Date(t)).map((x) => [x.type, x.value]),
    );
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - t;
  };
  let t = guess - offset(guess);
  t = guess - offset(t);
  return new Date(t).toISOString();
}

export const isStudent = (role: string) => role === "student";

/** Subteam colors for tiles (falls back to the accent). */
export function subteamColor(s: string | null | undefined): string {
  const k = (s ?? "").toLowerCase();
  if (k.includes("prog") || k.includes("soft")) return "#1d4ed8";
  if (k.includes("mech") || k.includes("build")) return "#b45309";
  if (k.includes("elec")) return "#7c3aed";
  if (k.includes("bus") || k.includes("biz")) return "#15803d";
  if (k.includes("media") || k.includes("outreach")) return "#be185d";
  if (k.includes("cad") || k.includes("design")) return "#0f766e";
  if (k.includes("drive")) return "#9a3412";
  return "#6b1e2a";
}

// ------------------------------------------------------------------ kiosk codes

/** Alphabet without look-alikes (no 0/O, 1/I). */
export const CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

/** Same as SQL att_code_for(): HMAC-SHA256(window, secret) → 6 characters. Browser only (WebCrypto). */
export async function kioskCode(secretHex: string, window: number): Promise<string> {
  const key = new Uint8Array(secretHex.match(/../g)!.map((h) => parseInt(h, 16)));
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(String(window))));
  let out = "";
  for (let i = 0; i < 6; i++) out += CODE_ALPHABET[sig[i] % 32];
  return out;
}

export const prettyCode = (c: string) => `${c.slice(0, 3)}-${c.slice(3)}`;

/** "18:30:00" → "6:30 PM" */
export function timeLabel(t: string | null | undefined): string {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** Current time in ms (a function so render code stays lint-clean; pages are dynamic anyway). */
export function nowMs(): number {
  return Date.now();
}
