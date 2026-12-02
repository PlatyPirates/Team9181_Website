// Grants & Sponsors: shared types, labels and small helpers (safe in client components).
// Tables live in supabase/migrations/0011_funding.sql.

export const FUNDING_PERMS = [
  "view", "view_amounts", "view_contacts", "view_confidential",
  "suggest", "edit_assigned", "comment", "create", "edit_any", "assign", "record_decision", "manage_funders",
  "approve", "delete", "export", "settings", "manage_permissions",
] as const;
export type FundingPerm = (typeof FUNDING_PERMS)[number];

export const ROLE_KEYS = [
  { key: "student", label: "Student" },
  { key: "student_leader", label: "Captain / Sub-team lead" },
  { key: "mentor", label: "Mentor" },
  { key: "mentor_business", label: "Business mentor" },
  { key: "parent", label: "Parent only" },
  { key: "lead", label: "Lead" },
  { key: "lead_finance", label: "Finance lead" },
  { key: "team_admin", label: "Team Admin" },
] as const;
export type RoleKey = (typeof ROLE_KEYS)[number]["key"];

/** Same mapping as SQL funding_role_key(). */
export function fundingRoleKey(p: {
  role: string; lead_title?: string | null; mentor_title?: string | null; student_title?: string | null; is_team_admin?: boolean | null;
}): RoleKey {
  if (p.role === "lead") return p.is_team_admin ? "team_admin" : p.lead_title === "finance" ? "lead_finance" : "lead";
  if (p.role === "mentor") return p.mentor_title === "business" ? "mentor_business" : "mentor";
  if (p.role === "student") return p.student_title === "team_captain" || p.student_title === "subteam_lead" ? "student_leader" : "student";
  return "parent";
}

export type Kind = "grant" | "sponsorship" | "in_kind" | "matching";
export const KINDS: { key: Kind; label: string; short: string }[] = [
  { key: "grant", label: "Grant", short: "Grant" },
  { key: "sponsorship", label: "Sponsorship", short: "Sponsor" },
  { key: "in_kind", label: "In-kind donation", short: "In-kind" },
  { key: "matching", label: "Matching gift", short: "Match" },
];
export const KIND_LABEL: Record<Kind, string> = Object.fromEntries(KINDS.map((k) => [k.key, k.label])) as Record<Kind, string>;
export const KIND_SHORT: Record<Kind, string> = Object.fromEntries(KINDS.map((k) => [k.key, k.short])) as Record<Kind, string>;

export type StatusGroup = "pipeline" | "progress" | "waiting" | "won" | "closed";
export const GROUPS: { key: StatusGroup; label: string; color: string }[] = [
  { key: "progress", label: "In progress", color: "#1f4e86" },
  { key: "waiting", label: "Waiting to hear", color: "#b45309" },
  { key: "pipeline", label: "Pipeline", color: "#78716c" },
  { key: "won", label: "Won", color: "#2f6b3a" },
  { key: "closed", label: "Closed", color: "#64748b" },
];
export const GROUP_LABEL = Object.fromEntries(GROUPS.map((g) => [g.key, g.label])) as Record<StatusGroup, string>;

export interface FundingStatus {
  key: string;
  label: string;
  grp: StatusGroup;
  step: number;
  color: string;
  sort: number;
  is_preset: boolean;
}

export const STEPS = ["Research", "Plan", "Draft", "Review", "Submit", "Decision", "Follow-up", "Handoff notes"] as const;
/** Status a step button moves to. Step 6 opens the decision form instead. */
export const STEP_STATUS: Record<number, string | null> = {
  1: "prospect", 2: "planning", 3: "drafting", 4: "review", 5: "submitted", 6: null, 7: "reporting", 8: "completed",
};

export const PRIORITIES = [
  { key: "high", label: "High" },
  { key: "medium", label: "Medium" },
  { key: "low", label: "Low" },
] as const;

export const CADENCES = [
  { key: "yearly", label: "Yearly" },
  { key: "twice_yearly", label: "Twice a year" },
  { key: "rolling", label: "Rolling (any time)" },
] as const;

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export const CATEGORIES = ["Registration", "Travel", "Parts", "Tools", "Outreach", "Team gear", "General"];

export const FUNDER_KINDS = [
  { key: "company", label: "Company" },
  { key: "corp_foundation", label: "Corporate foundation" },
  { key: "foundation", label: "Private or community foundation" },
  { key: "government", label: "Government agency" },
  { key: "school", label: "School or district" },
  { key: "program", label: "FIRST or program" },
  { key: "community", label: "Community group (Rotary, Lions…)" },
  { key: "individual", label: "Individual donor" },
] as const;
export const FUNDER_KIND_LABEL = Object.fromEntries(FUNDER_KINDS.map((k) => [k.key, k.label])) as Record<string, string>;

export const RELATIONSHIPS = [
  { key: "warm", label: "Warm: they know us" },
  { key: "neutral", label: "Neutral" },
  { key: "cold", label: "Cold: no contact" },
] as const;

export const ASSIGNEE_ROLES = [
  { key: "owner", label: "Owner" },
  { key: "writer", label: "Writer" },
  { key: "reviewer", label: "Reviewer" },
  { key: "data", label: "Photos & data" },
  { key: "submitter", label: "Submitter" },
] as const;
export const ASSIGNEE_ROLE_LABEL = Object.fromEntries(ASSIGNEE_ROLES.map((r) => [r.key, r.label])) as Record<string, string>;

export const DATE_TYPES = [
  { key: "opens", label: "Opens" },
  { key: "loi_due", label: "Letter of intent due" },
  { key: "draft_due", label: "Internal draft due" },
  { key: "app_due", label: "Application due" },
  { key: "decision", label: "Decision expected" },
  { key: "funds", label: "Funds expected" },
  { key: "report_due", label: "Report due" },
  { key: "thanks_due", label: "Thank-you due" },
  { key: "site_visit", label: "Site visit / demo" },
  { key: "custom", label: "Other" },
] as const;
export const DATE_TYPE_LABEL = Object.fromEntries(DATE_TYPES.map((d) => [d.key, d.label])) as Record<string, string>;

export const DOC_TAGS = [
  { key: "draft", label: "Draft" },
  { key: "supporting", label: "Supporting" },
  { key: "submitted", label: "Submitted" },
  { key: "award_letter", label: "Award letter" },
  { key: "report", label: "Report" },
  { key: "receipt", label: "Receipt" },
  { key: "photo", label: "Photo" },
  { key: "other", label: "Other" },
] as const;
export const DOC_TAG_LABEL = Object.fromEntries(DOC_TAGS.map((d) => [d.key, d.label])) as Record<string, string>;

export const ROUNDS = [
  { key: "full", label: "Full application" },
  { key: "loi", label: "Letter of intent" },
  { key: "revision", label: "Revision / resubmission" },
  { key: "report", label: "Final report" },
] as const;
export const ROUND_LABEL = Object.fromEntries(ROUNDS.map((r) => [r.key, r.label])) as Record<string, string>;

export const METHODS = [
  { key: "online", label: "Online form" },
  { key: "email", label: "Email" },
  { key: "mail", label: "Mail" },
  { key: "in_person", label: "In person" },
  { key: "other", label: "Other" },
] as const;
export const METHOD_LABEL = Object.fromEntries(METHODS.map((r) => [r.key, r.label])) as Record<string, string>;

export const DECISIONS = [
  { key: "awarded", label: "Awarded" },
  { key: "partial", label: "Partly awarded" },
  { key: "declined", label: "Declined" },
  { key: "waitlisted", label: "Waitlisted" },
  { key: "withdrawn", label: "Withdrawn" },
] as const;
export const DECISION_STATUS: Record<string, string> = {
  awarded: "awarded", partial: "awarded", declined: "declined", waitlisted: "waitlisted", withdrawn: "withdrawn",
};

export const OBLIGATION_TYPES = [
  { key: "thanks", label: "Thank-you letter" },
  { key: "logo_robot", label: "Logo on robot" },
  { key: "logo_shirt", label: "Logo on shirt" },
  { key: "website", label: "Website listing" },
  { key: "social", label: "Social post" },
  { key: "site_visit", label: "Site visit / demo" },
  { key: "report", label: "Report" },
  { key: "custom", label: "Other" },
] as const;
export const OBLIGATION_LABEL = Object.fromEntries(OBLIGATION_TYPES.map((o) => [o.key, o.label])) as Record<string, string>;

export const TOPICS = ["Team history", "Outreach", "Budget", "Impact", "Diversity", "Students", "Sustainability", "Other"];

// ---------------------------------------------------------------- rows

export interface FunderRow {
  id: string;
  name: string;
  kind: string;
  website: string | null;
  logo_path: string | null;
  focus: string | null;
  connection: string | null;
  restrictions: string | null;
  matching_program: boolean;
  matching_notes: string | null;
  owner_id: string | null;
  relationship: "warm" | "neutral" | "cold" | null;
  show_on_site: boolean;
  site_tier: string | null;
  site_name: string | null;
  archived_at: string | null;
}
export const FUNDER_COLS =
  "id, name, kind, website, logo_path, focus, connection, restrictions, matching_program, matching_notes, owner_id, relationship, show_on_site, site_tier, site_name, archived_at";

export interface ItemRow {
  id: string;
  funder_id: string;
  previous_id: string | null;
  kind: Kind;
  title: string;
  season: string;
  status: string;
  priority: "high" | "medium" | "low";
  apply_url: string | null;
  account_hint: string | null;
  eligibility: string | null;
  recurring: boolean;
  cadence: string | null;
  usual_open_month: number | null;
  usual_due_month: number | null;
  categories: string[];
  confidential: boolean;
  decision: string | null;
  decision_date: string | null;
  funds_received_on: string | null;
  period_start: string | null;
  period_end: string | null;
  spending_rules: string | null;
  reviewer_feedback: string | null;
  progress_override: number | null;
  owner_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}
export const ITEM_COLS =
  "id, funder_id, previous_id, kind, title, season, status, priority, apply_url, account_hint, eligibility, recurring, cadence, usual_open_month, usual_due_month, categories, confidential, decision, decision_date, funds_received_on, period_start, period_end, spending_rules, reviewer_feedback, progress_override, owner_id, created_by, created_at, updated_at, archived_at";

export interface MoneyRow {
  item_id: string;
  amount_min: number | null;
  amount_max: number | null;
  amount_requested: number | null;
  amount_awarded: number | null;
  inkind_value: number | null;
  inkind_desc: string | null;
  paid_to: string | null;
}
export const MONEY_COLS = "item_id, amount_min, amount_max, amount_requested, amount_awarded, inkind_value, inkind_desc, paid_to";

export interface TaskRow { id: string; item_id: string; label: string; sort: number; assignee_id: string | null; due_on: string | null; done_at: string | null; done_by: string | null }
export interface DateRow { id: string; item_id: string; type: string; label: string | null; on_date: string; at_time: string | null; approx: boolean; done_at: string | null }
export interface AssigneeRow { item_id: string; user_id: string; role: string }
export interface ResponseRow {
  id: string; item_id: string; sort: number; prompt: string; answer: string; limit_value: number | null;
  limit_unit: "chars" | "words" | "none"; stage: "draft" | "review" | "final"; in_bank: boolean; topics: string[];
  source_id: string | null; updated_by: string | null; updated_at: string;
}
export interface SubmissionRow {
  id: string; item_id: string; round: string; submitted_at: string; submitted_by: string | null; method: string;
  reference: string | null; answers: { prompt: string; answer: string; limit_value?: number | null; limit_unit?: string }[];
  notes: { by: string; at: string; text: string }[]; recorded_by: string | null; created_at: string;
}
export interface DocumentRow {
  id: string; item_id: string; submission_id: string | null; tag: string; title: string; storage_path: string | null;
  link_url: string | null; mime: string | null; size_bytes: number | null; version: number; replaces_id: string | null;
  uploaded_by: string | null; uploaded_at: string; deleted_at: string | null;
}
export interface ObligationRow { id: string; item_id: string; type: string; label: string | null; due_on: string | null; owner_id: string | null; done_on: string | null; proof_url: string | null }
export interface RetroRow {
  item_id: string; went_well: string | null; change_next: string | null; tips_next_year: string | null; hours_spent: number | null;
  worth_it: number | null; reapply: string | null; relationship: string | null; written_by: string | null; updated_at: string;
}
export interface ActivityRow { id: number; item_id: string; actor_id: string | null; at: string; kind: string; detail: Record<string, unknown>; body: string | null }
export interface ContactRow { id: string; funder_id: string; name: string; title: string | null; email: string | null; phone: string | null; preferred: string | null; is_primary: boolean; notes: string | null }

// ---------------------------------------------------------------- helpers

/** "2026-27" for a date in a season that starts in `startMonth` (1–12). */
export function seasonFor(d: Date, startMonth = 8): string {
  const y = d.getFullYear();
  const start = d.getMonth() + 1 >= startMonth ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}
export function nextSeason(season: string): string {
  const y = parseInt(season.slice(0, 4), 10) + 1;
  return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
}
export const seasonLabel = (s: string) => s.replace("-", "–");
export function prevSeason(season: string): string {
  const y = parseInt(season.slice(0, 4), 10) - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
}
/** Seasons people can file a record under: next season, this one, and `back` past ones (newest first). */
export function seasonChoices(current: string, back = 8): string[] {
  const out = [nextSeason(current), current];
  let s = current;
  for (let k = 0; k < back; k++) { s = prevSeason(s); out.push(s); }
  return out;
}

export function progressOf(tasks: Pick<TaskRow, "done_at">[], override: number | null): { pct: number; done: number; total: number; manual: boolean } {
  const total = tasks.length;
  const done = tasks.filter((t) => t.done_at).length;
  if (override != null) return { pct: override, done, total, manual: true };
  return { pct: total ? Math.round((done / total) * 100) : 0, done, total, manual: false };
}

const USD = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
export const money = (n: number | null | undefined) => (n == null ? "–" : USD.format(Number(n)));

/** Today's date as YYYY-MM-DD in Central time (the team's time zone). */
export function todayCT(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
export function daysBetween(fromYmd: string, toYmd: string): number {
  return Math.round((Date.parse(toYmd + "T00:00:00Z") - Date.parse(fromYmd + "T00:00:00Z")) / 86400000);
}
export function shortDate(ymd: string | null | undefined, withYear = false): string {
  if (!ymd) return "";
  const d = new Date(ymd.slice(0, 10) + "T12:00:00Z");
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" });
}
export function dateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });
}
export function timeLabel(t: string | null): string {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  const ampm = h >= 12 ? "PM" : "AM";
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${ampm} CT`;
}

/** Earliest date that isn't done. */
export function nextDue<T extends Pick<DateRow, "on_date" | "done_at" | "type">>(dates: T[]): T | null {
  return dates.filter((d) => !d.done_at && d.type !== "opens").sort((a, b) => a.on_date.localeCompare(b.on_date))[0] ?? null;
}

export function dueTone(ymd: string | null | undefined, today: string): "soon" | "near" | "later" | "past" | null {
  if (!ymd) return null;
  const n = daysBetween(today, ymd);
  if (n < 0) return "past";
  if (n <= 7) return "soon";
  if (n <= 21) return "near";
  return "later";
}

export function countWords(s: string): number {
  return s.trim() ? s.trim().split(/\s+/).length : 0;
}

/** Sponsor tier by award amount, matching lib/sponsor-tiers.ts ranges. */
export function tierForAmount(n: number | null | undefined): string | null {
  if (n == null) return null;
  if (n >= 10000) return "admiral";
  if (n >= 5000) return "flagship";
  if (n >= 2000) return "captain";
  if (n >= 1000) return "first-mate";
  if (n >= 100) return "crew";
  return null;
}

export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

const AV_COLORS = ["#6b1e2a", "#0f766e", "#4338ca", "#b45309", "#475569", "#be185d", "#15803d", "#1e40af"];
export function avatarColor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return AV_COLORS[h % AV_COLORS.length]!;
}

export function safeFileName(name: string): string {
  const base = name.normalize("NFKD").replace(/[^\w.\- ]+/g, "").replace(/\s+/g, "-").slice(-120);
  return base || "file";
}
