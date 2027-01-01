import "server-only";
import { cache } from "react";
import { createClient } from "@/utils/supabase/server";
import type { Member } from "@/lib/auth";
import { visibleApps, type PortalApp } from "@/lib/portal-apps";

/**
 * Apps that need a per-app "Open app" permission (open_app in their permission
 * tables). Students don't have it unless someone granted it; everyone else does
 * by default. See supabase/migrations/0024_app_access.sql.
 */
const GATED: Record<string, string> = { finances: "fin_can", purchases: "pur_can", inventory: "inv_can", tasks: "tsk_can", scouting: "sct_can", documentation: "doc_can", checklists: "chk_can" };

/** visibleApps, minus gated apps this member can't open. */
export const appsFor = cache(async (m: Member): Promise<PortalApp[]> => {
  const apps = visibleApps(m.role);
  const sb = await createClient();
  const keys = apps.map((a) => a.key).filter((k) => k in GATED);
  // Team Credentials: Leads, and anyone who was given an account. No answer (0109 not run yet) means no tile.
  const creds = sb.rpc("cred_open").then(({ data }) => data === true);
  const results = await Promise.all(
    keys.map(async (k) => {
      const { data, error } = await sb.rpc(GATED[k]!, { want: k === "tasks" || k === "checklists" ? "view" : "open_app" });
      // No answer from Checklists means 0124 hasn't been run yet, so there's nothing to open.
      if (error && k === "checklists") return [k, false] as const;
      // If the check itself fails, keep the tile; the app's own pages still check.
      if (error) return [k, true] as const;
      return [k, data === true] as const;
    }),
  );
  const hidden = new Set(results.filter(([, ok]) => !ok).map(([k]) => k));
  if (!(await creds)) hidden.add("credentials");
  return apps.filter((a) => !hidden.has(a.key));
});

export interface StudentAccessRow {
  id: string;
  name: string;
  title: string;
  pending: boolean;
  /** Can open the app right now (grant, or the student role default). */
  on: boolean;
  /** On or off because of a per-person setting, not the role default. */
  personal: boolean;
  grantedBy: string | null;
  grantedAt: string | null;
  expiresOn: string | null;
}

/** Every student, and whether they can open Finances ("fin") or Purchases ("pur"). */
export async function loadStudentAccess(app: "fin" | "pur"): Promise<{ rows: StudentAccessRow[]; roleDefaults: Record<string, boolean> }> {
  const sb = await createClient();
  const [{ data: people }, { data: overrides }, { data: defaults }] = await Promise.all([
    sb.from("profiles").select("id, full_name, username, role, student_title, status")
      .eq("role", "student").neq("status", "disabled").order("full_name"),
    sb.from(`${app}_perm_overrides`).select("user_id, allow, set_by, set_at, expires_on").eq("perm", "open_app"),
    sb.from(`${app}_role_defaults`).select("role_key").eq("perm", "open_app").in("role_key", ["student", "student_leader"]),
  ]);
  const roleDefaults = {
    student: (defaults ?? []).some((d) => d.role_key === "student"),
    student_leader: (defaults ?? []).some((d) => d.role_key === "student_leader"),
  };
  const today = new Date().toISOString().slice(0, 10);
  const byUser = new Map((overrides ?? [])
    .filter((o) => !o.expires_on || (o.expires_on as string) >= today)
    .map((o) => [o.user_id as string, o]));
  const setters = Array.from(new Set(Array.from(byUser.values()).map((o) => o.set_by as string | null).filter(Boolean) as string[]));
  const { data: names } = setters.length
    ? await sb.from("profiles").select("id, full_name, username").in("id", setters)
    : { data: [] as { id: string; full_name: string | null; username: string }[] };
  const nameOf = new Map((names ?? []).map((n) => [n.id as string, (n.full_name as string) || (n.username as string)]));
  const TITLE: Record<string, string> = { team_captain: "Team Captain", subteam_lead: "Subteam Lead" };
  const rows = (people ?? []).map((p) => {
    const leader = p.student_title === "team_captain" || p.student_title === "subteam_lead";
    const o = byUser.get(p.id as string);
    const byRole = leader ? roleDefaults.student_leader : roleDefaults.student;
    return {
      id: p.id as string,
      name: (p.full_name as string) || (p.username as string),
      title: TITLE[p.student_title as string] ?? "Student",
      pending: p.status === "pending",
      on: o ? (o.allow as boolean) : byRole,
      personal: !!o,
      grantedBy: o?.set_by ? nameOf.get(o.set_by as string) ?? null : null,
      grantedAt: (o?.set_at as string) ?? null,
      expiresOn: (o?.expires_on as string) ?? null,
    };
  });
  return { rows, roleDefaults };
}

/**
 * Turn app access on or off for one student. Matches the role default by
 * removing the personal setting, so a later role-wide change still applies.
 */
export async function writeStudentAccess(app: "fin" | "pur", me: Member, userId: string, on: boolean): Promise<{ error?: string; ok?: boolean }> {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return { error: "Unknown student." };
  const sb = await createClient();
  const { data: p } = await sb.from("profiles").select("role, student_title").eq("id", userId).maybeSingle();
  if (!p || p.role !== "student") return { error: "Only students need access turned on." };
  const roleKey = p.student_title === "team_captain" || p.student_title === "subteam_lead" ? "student_leader" : "student";
  const { data: def } = await sb.from(`${app}_role_defaults`).select("role_key").eq("perm", "open_app").eq("role_key", roleKey).maybeSingle();
  const table = `${app}_perm_overrides`;
  const { error } = on === !!def
    ? await sb.from(table).delete().eq("user_id", userId).eq("perm", "open_app")
    : await sb.from(table).upsert({
        user_id: userId, perm: "open_app", allow: on, set_by: me.id, set_at: new Date().toISOString(), expires_on: null,
      });
  return error ? { error: error.message } : { ok: true };
}
