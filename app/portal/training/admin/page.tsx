import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { requireTrn } from "@/lib/training-server";
import { roleLabel, type Member } from "@/lib/auth";
import { fundingRoleKey } from "@/lib/funding";
import { PeopleGrid, RoleGrid, type OverrideRow, type PermDef, type PersonRow } from "./PermGrids";
import { PageHead, muted, sectionTitle } from "../_components/ui";
import { TrnNav } from "../_components/nav";

export const metadata: Metadata = { title: "Permissions · Training" };

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireTrn("/portal/training/admin", "manage_permissions");
  const tab = (await searchParams).tab === "people" ? "people" : "roles";
  const sb = await createClient();
  const [{ data: perms }, { data: defaults }, { data: overrides }, { data: people }] = await Promise.all([
    sb.from("trn_perms").select("key, label, description, grp, sort").order("sort"),
    sb.from("trn_role_defaults").select("role_key, perm"),
    sb.from("trn_perm_overrides").select("user_id, perm, allow, expires_on, note"),
    sb.from("profiles").select("id, full_name, username, role, lead_title, student_title, mentor_title, is_team_admin, is_alumni, is_drive_team, status").neq("status", "disabled").order("full_name"),
  ]);
  const ORDER: Record<string, number> = { lead: 0, mentor: 1, student: 2, parent: 3 };
  const rows: PersonRow[] = ((people ?? []) as (Member & { mentor_title: string | null; is_team_admin: boolean; is_alumni: boolean; is_drive_team: boolean })[])
    .sort((a, b) => (ORDER[a.role] ?? 9) - (ORDER[b.role] ?? 9) || (a.full_name || a.username).localeCompare(b.full_name || b.username))
    .map((p) => ({ id: p.id, name: p.full_name || p.username, roleLabel: roleLabel(p), roleKey: fundingRoleKey(p), pending: p.status === "pending" }));

  return (
    <main className="mx-auto max-w-[1400px] px-6 py-10">
      <PageHead eyebrowText="TRN · Admin" title="Permissions">
        Each role has defaults. Override any permission for one person in the People tab. Changes apply right away.
      </PageHead>
      <TrnNav active="permissions" ctx={ctx} />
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
              Write, Publish and See progress apply in a person&apos;s own areas (their mentor area, their subteams for Captains and
              Sub-Team Leads, plus extra areas from the Areas tab). All areas lifts that limit. Mentors without an area can&apos;t write until you give them one.
            </p>
            <RoleGrid perms={(perms ?? []) as PermDef[]} defaults={(defaults ?? []) as { role_key: string; perm: string }[]} />
          </>
        ) : (
          <>
            <h2 className={sectionTitle}>People</h2>
            <p className={`mb-3 mt-1 text-sm ${muted}`}>For example, let one alumni mentor publish, or let a parent volunteer take training.</p>
            <PeopleGrid people={rows} perms={(perms ?? []) as PermDef[]} defaults={(defaults ?? []) as { role_key: string; perm: string }[]}
              overrides={(overrides ?? []) as OverrideRow[]} />
          </>
        )}
      </section>
    </main>
  );
}
