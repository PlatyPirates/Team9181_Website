import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { requireEvt } from "@/lib/events-server";
import { roleLabel, type Member } from "@/lib/auth";
import { evtRoleKey } from "@/lib/events";
import { PeopleGrid, RoleGrid, type OverrideRow, type PermDef, type PersonRow } from "./PermGrids";
import { PageHead, muted, sectionTitle } from "../_components/ui";
import { EvtNav } from "../_components/nav";

export const metadata: Metadata = { title: "Permissions · Team Events" };

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireEvt("/portal/events/admin", "manage_permissions");
  const tab = (await searchParams).tab === "people" ? "people" : "roles";
  const sb = await createClient();
  const [{ data: perms }, { data: defaults }, { data: overrides }, { data: people }] = await Promise.all([
    sb.from("evt_perms").select("key, label, description, grp, sort").order("sort"),
    sb.from("evt_role_defaults").select("role_key, perm"),
    sb.from("evt_perm_overrides").select("user_id, perm, allow, expires_on, note"),
    sb.from("profiles").select("id, full_name, username, role, lead_title, student_title, mentor_title, is_team_admin, is_alumni, is_drive_team, status").neq("status", "disabled").order("full_name"),
  ]);
  const ORDER: Record<string, number> = { lead: 0, mentor: 1, student: 2, parent: 3 };
  const rows: PersonRow[] = ((people ?? []) as (Member & { mentor_title: string | null; is_team_admin: boolean; is_alumni: boolean; is_drive_team: boolean })[])
    .sort((a, b) => (ORDER[a.role] ?? 9) - (ORDER[b.role] ?? 9) || (a.full_name || a.username).localeCompare(b.full_name || b.username))
    .map((p) => ({ id: p.id, name: p.full_name || p.username, roleLabel: roleLabel(p), roleKey: evtRoleKey(p), pending: p.status === "pending" }));

  return (
    <main className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHead eyebrowText="EVT · Admin" title="Permissions">
        Each role has defaults. Override any permission for one person in the People tab. Changes apply right away.
      </PageHead>
      <EvtNav active="permissions" ctx={ctx} />
      <nav className="mt-4 flex gap-2" aria-label="Permission views">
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
            <p className={`mb-3 mt-1 text-sm ${muted}`}>
              Team Captains have their own column (mentor-level by default). Sub-Team Leads follow the student defaults. Organizers can always run their own events.
            </p>
            <RoleGrid perms={(perms ?? []) as PermDef[]} defaults={(defaults ?? []) as { role_key: string; perm: string }[]} />
          </>
        ) : (
          <>
            <h2 className={sectionTitle}>People</h2>
            <p className={`mb-3 mt-1 text-sm ${muted}`}>For example, let a Sub-Team Lead create events, or let a parent volunteer check people in.</p>
            <PeopleGrid people={rows} perms={(perms ?? []) as PermDef[]} defaults={(defaults ?? []) as { role_key: string; perm: string }[]}
              overrides={(overrides ?? []) as OverrideRow[]} />
          </>
        )}
      </section>
    </main>
  );
}
