import "server-only";
// What the permission pages in Settings read. The same rows as each app's own permissions page.
import { createClient } from "@/utils/supabase/server";
import { roleLabel, type Member } from "@/lib/auth";
import { fundingRoleKey } from "@/lib/funding";
import { evtRoleKey } from "@/lib/events";
import { money } from "@/lib/purchases";
import type { PermApp } from "@/lib/settings";
import type { OverrideRow, PermDef, PersonRow } from "@/components/portal/PermGrids";
import type { GridMember } from "@/app/portal/calendar/admin/permissions/PermissionGrid";

type Row = Member & { mentor_title: string | null; is_team_admin: boolean; is_alumni: boolean; is_drive_team: boolean };
const PREFIX: Record<Exclude<PermApp, "calendar">, { pre: string; key: (p: Row) => string }> = {
  sponsors: { pre: "funding", key: fundingRoleKey }, inventory: { pre: "inv", key: fundingRoleKey }, attendance: { pre: "att", key: fundingRoleKey },
  training: { pre: "trn", key: fundingRoleKey }, purchases: { pre: "pur", key: fundingRoleKey }, finances: { pre: "fin", key: fundingRoleKey },
  events: { pre: "evt", key: evtRoleKey }, scouting: { pre: "sct", key: evtRoleKey }, documentation: { pre: "doc", key: evtRoleKey }, tasks: { pre: "tsk", key: evtRoleKey }, checklists: { pre: "chk", key: evtRoleKey }, dashboard: { pre: "dash", key: evtRoleKey },
};

/** Everyone who can still sign in or is waiting to: Leads, mentors, students, then parents, by name. */
export async function loadPeople(): Promise<Row[]> {
  const sb = await createClient();
  const { data } = await sb.from("profiles")
    .select("id, full_name, username, role, lead_title, student_title, mentor_title, is_team_admin, is_alumni, is_drive_team, status, subteam").neq("status", "disabled").order("full_name");
  const ORDER: Record<string, number> = { lead: 0, mentor: 1, student: 2, parent: 3 };
  return ((data ?? []) as Row[]).sort((a, b) => (ORDER[a.role] ?? 9) - (ORDER[b.role] ?? 9) || (a.full_name || a.username).localeCompare(b.full_name || b.username));
}

export async function loadAppPerms(app: Exclude<PermApp, "calendar">) {
  const { pre, key } = PREFIX[app];
  const sb = await createClient();
  const [{ data: perms }, { data: defaults }, { data: overrides }, people, { data: pur }] = await Promise.all([
    sb.from(`${pre}_perms`).select("key, label, description, grp, sort").order("sort"),
    sb.from(`${pre}_role_defaults`).select("role_key, perm"),
    sb.from(`${pre}_perm_overrides`).select("user_id, perm, allow, expires_on, note"),
    loadPeople(),
    app === "purchases" ? sb.from("pur_settings").select("small_max, large_over, submit_mode").maybeSingle() : Promise.resolve({ data: null }),
  ]);
  return {
    // Purchases' labels carry the live limits, like on its own page.
    perms: ((perms ?? []) as PermDef[]).map((p) => !pur ? p
      : p.key === "approve" ? { ...p, description: `Approve requests up to ${money(Number(pur.small_max))}` }
        : p.key === "approve_big" ? { ...p, description: `Approve any size (over ${money(Number(pur.large_over))} takes two approvers)` } : p),
    defaults: (defaults ?? []) as { role_key: string; perm: string }[],
    overrides: (overrides ?? []) as OverrideRow[],
    people: people.map((p): PersonRow => ({ id: p.id, name: p.full_name || p.username, roleLabel: roleLabel(p), roleKey: key(p), extraKey: app === "scouting" && p.is_drive_team ? "drive_team" : undefined, pending: p.status === "pending" })),
    submitLimited: pur?.submit_mode === "selected",
  };
}

/** Team Calendar's grid: one row of boxes per person, no role defaults. */
export async function loadCalendarGrid(): Promise<{ members: GridMember[]; catalog: { key: string; label: string; description: string }[] }> {
  const sb = await createClient();
  const [people, { data: grants }, { data: catalog }, { data: links }] = await Promise.all([
    loadPeople(),
    sb.from("calendar_user_permissions").select("user_id, permission"),
    sb.from("calendar_permissions").select("key, label, description, sort").order("sort"),
    sb.from("guardian_links").select("parent_id"),
  ]);
  const parents = new Set((links ?? []).map((l) => l.parent_id as string));
  const byUser = new Map<string, string[]>();
  for (const g of grants ?? []) byUser.set(g.user_id as string, [...(byUser.get(g.user_id as string) ?? []), g.permission as string]);
  const ORDER: Record<string, number> = { lead: 0, mentor: 1, parent: 2, student: 3 };
  return {
    members: people.map((p) => ({
      id: p.id,
      name: p.full_name || p.username,
      role: roleLabel(p) + (parents.has(p.id) && p.role !== "parent" ? " · Parent" : ""),
      roleSort: ORDER[p.role] ?? 9,
      pending: p.status === "pending",
      perms: byUser.get(p.id) ?? [],
    })).sort((a, b) => a.roleSort - b.roleSort || a.name.localeCompare(b.name)),
    catalog: (catalog ?? []).map((c) => ({ key: c.key as string, label: c.label as string, description: c.description as string })),
  };
}
