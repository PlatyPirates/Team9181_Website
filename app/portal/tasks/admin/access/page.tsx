import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { requireMember, roleLabel, type Member } from "@/lib/auth";
import { evtRoleKey } from "@/lib/events";
import { PeopleGrid, RoleGrid, type OverrideRow, type PermDef, type PersonRow } from "../PermGrids";
import { AdminNav, TaskPage } from "../../_components/shell";
import { Empty, muted, sectionTitle } from "../../_components/bits";

export const metadata: Metadata = { title: "Permissions · Tasks" };

// Rendered on the server like the other apps' permission pages: it's opened rarely, by a few Leads.
export default async function TasksAccessPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requireMember("/portal/tasks/admin/access");
  const sb = await createClient();
  const { data: allowed } = await sb.rpc("tsk_can", { want: "manage_permissions" });
  if (!allowed) {
    return <TaskPage title="Permissions"><Empty>Only Leads can change Tasks permissions.</Empty></TaskPage>;
  }
  const tab = (await searchParams).tab === "people" ? "people" : "roles";
  const [{ data: perms }, { data: defaults }, { data: overrides }, { data: people }] = await Promise.all([
    sb.from("tsk_perms").select("key, label, description, grp, sort").order("sort"),
    sb.from("tsk_role_defaults").select("role_key, perm"),
    sb.from("tsk_perm_overrides").select("user_id, perm, allow, expires_on, note"),
    sb.from("profiles").select("id, full_name, username, role, lead_title, student_title, mentor_title, is_team_admin, is_alumni, is_drive_team, status").neq("status", "disabled").order("full_name"),
  ]);
  const ORDER: Record<string, number> = { lead: 0, mentor: 1, student: 2, parent: 3 };
  const rows: PersonRow[] = ((people ?? []) as (Member & { mentor_title: string | null; is_team_admin: boolean; is_alumni: boolean; is_drive_team: boolean })[])
    .sort((a, b) => (ORDER[a.role] ?? 9) - (ORDER[b.role] ?? 9) || (a.full_name || a.username).localeCompare(b.full_name || b.username))
    .map((p) => ({ id: p.id, name: p.full_name || p.username, roleLabel: roleLabel(p), roleKey: evtRoleKey(p), pending: p.status === "pending" }));
  const defs = (perms ?? []) as PermDef[];
  const def = (defaults ?? []) as { role_key: string; perm: string }[];
  return (
    <TaskPage title="Permissions"
      actions={<AdminNav />}
      sub="Each role has defaults. Override any permission for one person in the People tab. People see a change the next time they open a page in Tasks.">
      <nav className="flex gap-2" aria-label="Permission views">
        {(["roles", "people"] as const).map((t) => (
          <Link key={t} href={`?tab=${t}`} aria-current={tab === t ? "page" : undefined}
            className={`rounded px-3 py-1 text-sm ${tab === t ? "bg-[color:var(--p-hint-bg)] font-semibold text-[color:var(--p-accent)]" : muted}`}>
            {t === "roles" ? "Role defaults" : "People"}
          </Link>
        ))}
      </nav>
      <section className="mt-4">
        {tab === "roles" ? (
          <>
            <h2 className={sectionTitle}>Role defaults</h2>
            <p className={`mb-3 mt-1 text-sm ${muted}`}>Open app has to be on for anything else to work. By default students suggest tasks and pick up ready ones; Sub-Team Leads run their own sub-teams&apos; boards; Team Captains, mentors and Leads run every board.</p>
            <RoleGrid perms={defs} defaults={def} />
          </>
        ) : (
          <>
            <h2 className={sectionTitle}>People</h2>
            <p className={`mb-3 mt-1 text-sm ${muted}`}>For example, let one student run every board, or give a parent access.</p>
            <PeopleGrid people={rows} perms={defs} defaults={def} overrides={(overrides ?? []) as OverrideRow[]} />
          </>
        )}
      </section>
    </TaskPage>
  );
}
