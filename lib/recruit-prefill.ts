import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Role } from "@/lib/auth";
import { gradYearOptions, INTERESTS } from "@/lib/profile";
import type { Inquiry } from "@/lib/recruiting";

/**
 * Turns a Join Us interest form (native or Google) into Profile app values.
 * Question titles vary between the website form and Google Forms, so answers
 * are matched loosely by question text, like extractStandardFields does.
 *
 * Consents are never copied: a member ticks those on Profile themselves.
 */

export type PrefillTable = "profiles" | "profile_contact" | "profile_household";

export interface PrefillItem {
  table: PrefillTable;
  key: string;
  label: string;
  value: string | number | string[];
}

export interface PrefillGuardian {
  name: string;
  email: string | null;
  phone: string | null;
  employer: string | null;
}

export interface PrefillPlan {
  items: PrefillItem[];
  guardian: PrefillGuardian | null;
}

export type PrefillInquiry = Pick<Inquiry, "id" | "kind" | "name" | "email" | "phone" | "organization" | "details" | "submitted_at">;

const clean = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);

function finder(details: Record<string, string> | null) {
  const entries = Object.entries(details ?? {}).map(([q, a]) => [q.toLowerCase(), clean(a, 2000)] as const);
  return (patterns: RegExp[], exclude?: RegExp) => {
    for (const p of patterns) {
      const hit = entries.find(([q, a]) => a && p.test(q) && !(exclude && exclude.test(q)));
      if (hit) return hit[1];
    }
    return "";
  };
}

/** "9th" / "10th grade" → graduation year, using the same August rollover as the Profile app. */
export function gradYearFromGrade(grade: string, now = new Date()): number | null {
  const m = grade.match(/\b(\d{1,2})(?:st|nd|rd|th)?\b/);
  if (!m) return null;
  const g = Number(m[1]);
  if (g < 6 || g > 12) return null;
  const schoolYearEnds = now.getMonth() >= 7 ? now.getFullYear() + 1 : now.getFullYear();
  const year = schoolYearEnds + (12 - g);
  return gradYearOptions(now).some((o) => o.value === String(year)) ? year : null;
}

/** The form's interest checkboxes ("Business - Recruiting, website…") → Profile interests. */
export function interestsFrom(answer: string): string[] {
  const out = new Set<string>();
  for (const i of INTERESTS) {
    if (i === "Not sure yet") continue;
    if (new RegExp(`(^|[,;]\\s*)${i}\\b`, "i").test(answer)) out.add(i);
  }
  if (/don.?t know|not sure/i.test(answer)) out.add("Not sure yet");
  return INTERESTS.filter((i) => out.has(i));
}

/** "123 Main St, Springfield, IL 62701" → street / city / state / zip, as best it can. */
export function splitAddress(raw: string, zipAnswer: string) {
  const text = raw.replace(/\s+/g, " ").trim();
  let zip = (zipAnswer.match(/\d{5}(?:-\d{4})?/) ?? [""])[0];
  let rest = text;
  const tail = text.match(/[,\s]+(\d{5}(?:-\d{4})?)\s*$/);
  if (tail) {
    zip ||= tail[1];
    rest = text.slice(0, tail.index).trim();
  }
  const parts = rest.split(",").map((p) => p.trim()).filter(Boolean);
  let line1 = rest;
  let city = "";
  let state = "";
  if (parts.length >= 3) {
    line1 = parts.slice(0, parts.length - 2).join(", ");
    city = parts[parts.length - 2];
    state = parts[parts.length - 1];
  } else if (parts.length === 2) {
    line1 = parts[0];
    const m = parts[1].match(/^(.*?)\s+([A-Za-z]{2})\.?$/);
    if (m) {
      city = m[1];
      state = m[2];
    } else city = parts[1];
  }
  if (/^[a-z]{2}$/i.test(state)) state = state.toUpperCase();
  return { line1: line1.slice(0, 160), city: city.slice(0, 80), state: state.slice(0, 40), zip: zip.slice(0, 12) };
}

/** Everything the form can fill for an account with this role and login email. */
export function buildPrefill(inq: PrefillInquiry, role: Role, loginEmail: string | null): PrefillPlan {
  const find = finder(inq.details);
  const items: PrefillItem[] = [];
  const add = (table: PrefillTable, key: string, label: string, value: string | number | string[] | null | undefined) => {
    if (value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) return;
    items.push({ table, key, label, value });
  };

  const name = clean(inq.name, 120);
  add("profiles", "full_name", "Full name", name);

  const formEmail = clean(inq.email, 160).toLowerCase();
  if (formEmail && formEmail !== (loginEmail ?? "").toLowerCase() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formEmail))
    add("profile_contact", "personal_email", "Personal email", formEmail);

  let guardian: PrefillGuardian | null = null;

  if (role === "student") {
    add("profiles", "school", "School", clean(inq.organization, 120) || clean(find([/school/]), 120));
    const grade = find([/grade/]);
    add("profiles", "grad_year", "Graduation year", grade ? gradYearFromGrade(grade) : null);
    const interests = find([/interested in working/, /interest/]);
    add("profiles", "interests", "Interests", interests ? interestsFrom(interests) : null);

    const address = find([/mailing address/, /street/, /address/], /e-?mail/);
    if (address) {
      const a = splitAddress(address, find([/zip/, /postal/]));
      add("profile_household", "address_line1", "Street address", a.line1);
      add("profile_household", "city", "City", a.city);
      add("profile_household", "state", "State", a.state);
      add("profile_household", "zip", "ZIP code", a.zip);
    } else {
      add("profile_household", "zip", "ZIP code", (find([/zip/, /postal/]).match(/\d{5}(?:-\d{4})?/) ?? [""])[0]);
    }

    const parentName = clean(find([/(parent|guardian).*name/]), 120);
    if (parentName) {
      guardian = {
        name: parentName,
        email: clean(find([/(parent|guardian).*e-?mail/]), 160).toLowerCase() || null,
        phone: clean(find([/(parent|guardian).*phone/]) || inq.phone, 30) || null,
        employer: clean(find([/work for/, /employer/, /compan/]), 120) || null,
      };
    }
  } else if (role === "mentor" || role === "lead") {
    add("profile_contact", "phone", "Mobile phone", clean(inq.phone, 30));
    add("profiles", "employer", "Employer", clean(inq.organization, 120));
    add("profiles", "job_title", "Job title", clean(find([/job title/, /area of work/]), 120));
  }

  return { items, guardian };
}

const isEmpty = (v: unknown) =>
  v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);

/**
 * Narrow a plan to what the profile doesn't have yet, so a prefill never
 * overwrites anything the member (or a Lead) already typed.
 */
export async function onlyMissing(sb: SupabaseClient, userId: string, plan: PrefillPlan): Promise<PrefillPlan> {
  const [{ data: p }, { data: c }, { data: h }, { count }] = await Promise.all([
    sb.from("profiles").select("username, full_name, school, grad_year, interests, employer, job_title").eq("id", userId).maybeSingle(),
    sb.from("profile_contact").select("phone, personal_email").eq("user_id", userId).maybeSingle(),
    sb.from("profile_household").select("address_line1, city, state, zip").eq("user_id", userId).maybeSingle(),
    sb.from("profile_guardians").select("id", { count: "exact", head: true }).eq("student_id", userId),
  ]);
  const current: Record<PrefillTable, Record<string, unknown>> = {
    profiles: (p ?? {}) as Record<string, unknown>,
    profile_contact: (c ?? {}) as Record<string, unknown>,
    profile_household: (h ?? {}) as Record<string, unknown>,
  };
  const items = plan.items.filter((it) => {
    const cur = current[it.table][it.key];
    // Sign-up fills full_name with the username when no name was given; treat that as empty.
    if (it.key === "full_name") return isEmpty(cur) || cur === current.profiles.username;
    return isEmpty(cur);
  });
  return { items, guardian: plan.guardian && (count ?? 0) === 0 ? plan.guardian : null };
}

/** Write a (narrowed) plan with the caller's client, so Profile → History shows who did it. */
export async function applyPrefill(sb: SupabaseClient, userId: string, plan: PrefillPlan): Promise<string | null> {
  const byTable = new Map<PrefillTable, Record<string, unknown>>();
  for (const it of plan.items) {
    if (!byTable.has(it.table)) byTable.set(it.table, {});
    byTable.get(it.table)![it.key] = it.value;
  }
  const now = new Date().toISOString();
  for (const [table, row] of byTable) {
    const res =
      table === "profiles"
        ? await sb.from("profiles").update(row).eq("id", userId)
        : await sb.from(table).upsert({ user_id: userId, ...row, updated_at: now }, { onConflict: "user_id" });
    if (res.error) return res.error.message;
  }
  if (plan.guardian) {
    const res = await sb.from("profile_guardians").insert({ student_id: userId, ...plan.guardian, relationship: null, updated_at: now });
    if (res.error) return res.error.message;
  }
  return null;
}

/** Human-readable lines for a plan ("School: Lincoln High"). */
export function describePlan(plan: PrefillPlan): [string, string][] {
  const rows: [string, string][] = plan.items.map((it) => [it.label, Array.isArray(it.value) ? it.value.join(", ") : String(it.value)]);
  if (plan.guardian) {
    const g = plan.guardian;
    rows.push(["Parent or guardian", [g.name, g.phone, g.email].filter(Boolean).join(" · ")]);
  }
  return rows;
}

export const INQUIRY_PREFILL_COLS = "id, kind, name, email, phone, organization, details, submitted_at";

/** Roles a recruit of each kind gets. */
export function roleForKind(kind: string): Role | null {
  return kind === "student" ? "student" : kind === "mentor" ? "mentor" : null;
}
