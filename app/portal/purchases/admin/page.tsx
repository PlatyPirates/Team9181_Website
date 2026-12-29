import type { Metadata } from "next";
import { createClient } from "@/utils/supabase/server";
import { requirePur, waitingCounts } from "@/lib/purchases-server";
import { roleLabel, type Member } from "@/lib/auth";
import { fundingRoleKey } from "@/lib/funding";
import { money } from "@/lib/purchases";
import { PeopleGrid, RoleGrid, type OverrideRow, type PermDef, type PersonRow } from "./PermGrids";
import { muted, sectionTitle } from "../_components/ui";
import PurPage, { Choices } from "../_components/PurPage";

export const metadata: Metadata = { title: "Permissions · Purchases" };

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requirePur("/portal/purchases/admin", "manage_permissions");
  const tab = (await searchParams).tab === "people" ? "people" : "roles";
  const sb = await createClient();
  const [{ data: perms }, { data: defaults }, { data: overrides }, { data: people }, waiting] = await Promise.all([
    sb.from("pur_perms").select("key, label, description, grp, sort").order("sort"),
    sb.from("pur_role_defaults").select("role_key, perm"),
    sb.from("pur_perm_overrides").select("user_id, perm, allow, expires_on, note"),
    sb.from("profiles").select("id, full_name, username, role, lead_title, student_title, mentor_title, is_team_admin, is_alumni, is_drive_team, status").neq("status", "disabled").order("full_name"),
    waitingCounts(),
  ]);
  const ORDER: Record<string, number> = { lead: 0, mentor: 1, student: 2, parent: 3 };
  const rows: PersonRow[] = ((people ?? []) as (Member & { mentor_title: string | null; is_team_admin: boolean; is_alumni: boolean; is_drive_team: boolean })[])
    .sort((a, b) => (ORDER[a.role] ?? 9) - (ORDER[b.role] ?? 9) || (a.full_name || a.username).localeCompare(b.full_name || b.username))
    .map((p) => ({ id: p.id, name: p.full_name || p.username, roleLabel: roleLabel(p), roleKey: fundingRoleKey(p), pending: p.status === "pending" }));
  const s = ctx.settings;
  // Labels carry the live limits so the grid reads right.
  const defs = ((perms ?? []) as PermDef[]).map((p) =>
    p.key === "approve" ? { ...p, description: `Approve requests up to ${money(s.small_max)}` }
      : p.key === "approve_big" ? { ...p, description: `Approve any size (over ${money(s.large_over)} takes two approvers)` } : p);

  return (
    <PurPage active="permissions" ctx={ctx} waiting={waiting} over="BUY · Admin" title="Permissions" sub={<>Each role has defaults. Override any permission for one person in the People tab. Changes apply right away.</>}>
      <div className="mt-4">
        <Choices label="Permission views" active={tab} size="px-3 py-1" items={[
          { key: "roles", label: "Role defaults", href: "/portal/purchases/admin?tab=roles" }, { key: "people", label: "People", href: "/portal/purchases/admin?tab=people" },
        ]} />
      </div>
      <section className="mt-4">
        {tab === "roles" ? (
          <>
            <h2 className={sectionTitle}>Role defaults</h2>
            <p className={`mb-3 mt-1 text-sm ${muted}`}>
              Everyone always sees their own requests. Plain Mentors don&apos;t approve unless you turn it on here or for one person.
              {s.submit_mode === "selected" && " Submitting is limited right now: plain students need Submit turned on for them in the People tab."}
            </p>
            <RoleGrid perms={defs} defaults={(defaults ?? []) as { role_key: string; perm: string }[]} />
          </>
        ) : (
          <>
            <h2 className={sectionTitle}>People</h2>
            <p className={`mb-3 mt-1 text-sm ${muted}`}>Give one mentor Approve small, or let a few students submit while submitting is limited.</p>
            <PeopleGrid people={rows} perms={defs} defaults={(defaults ?? []) as { role_key: string; perm: string }[]}
              overrides={(overrides ?? []) as OverrideRow[]} />
          </>
        )}
      </section>
    </PurPage>
  );
}
