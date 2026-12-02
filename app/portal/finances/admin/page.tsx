import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { pendingRequests, requireFin } from "@/lib/finance-server";
import { roleLabel, type Member } from "@/lib/auth";
import { fundingRoleKey } from "@/lib/funding";
import { PeopleGrid, RoleGrid, type OverrideRow, type PermDef, type PersonRow } from "./PermGrids";
import { FinNav, PageHead, btnSmall, muted, sectionTitle } from "../_components/ui";

export const metadata: Metadata = { title: "Permissions · Finances" };

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireFin("/portal/finances/admin", "manage_permissions");
  const tab = (await searchParams).tab === "people" ? "people" : "roles";
  const sb = await createClient();
  const [{ data: perms }, { data: defaults }, { data: overrides }, { data: people }, pending] = await Promise.all([
    sb.from("fin_perms").select("key, label, description, grp, sort").order("sort"),
    sb.from("fin_role_defaults").select("role_key, perm"),
    sb.from("fin_perm_overrides").select("user_id, perm, allow, expires_on, note"),
    sb.from("profiles").select("id, full_name, username, role, lead_title, student_title, mentor_title, is_team_admin, is_alumni, status").neq("status", "disabled").order("full_name"),
    pendingRequests(ctx),
  ]);
  const ORDER: Record<string, number> = { lead: 0, mentor: 1, student: 2, parent: 3 };
  const rows: PersonRow[] = ((people ?? []) as (Member & { mentor_title: string | null; is_team_admin: boolean; is_alumni: boolean })[])
    .sort((a, b) => (ORDER[a.role] ?? 9) - (ORDER[b.role] ?? 9) || (a.full_name || a.username).localeCompare(b.full_name || b.username))
    .map((p) => ({ id: p.id, name: p.full_name || p.username, roleLabel: roleLabel(p), roleKey: fundingRoleKey(p), pending: p.status === "pending" }));

  return (
    <main className="mx-auto max-w-[1400px] px-6 py-10">
      <PageHead eyebrowText="FIN · Admin" title="Permissions"
        actions={ctx.can("settings") ? <Link href="/portal/finances/admin/settings" className={btnSmall}>Settings</Link> : null}>
        Each role has defaults. Override any one permission for one person in the People tab. Changes apply right away.
      </PageHead>
      <FinNav active="admin" can={ctx.can} pending={pending} />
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
            <p className={`mb-3 mt-1 text-sm ${muted}`}>The Finance Lead is the treasurer. Everyone always sees their own fees and their own requests, and parents see their student&apos;s fees, whatever this grid says.</p>
            <RoleGrid perms={(perms ?? []) as PermDef[]} defaults={(defaults ?? []) as { role_key: string; perm: string }[]} />
          </>
        ) : (
          <>
            <h2 className={sectionTitle}>People</h2>
            <p className={`mb-3 mt-1 text-sm ${muted}`}>A student treasurer? Turn on Record and Manage fees for them here.</p>
            <PeopleGrid people={rows} perms={(perms ?? []) as PermDef[]} defaults={(defaults ?? []) as { role_key: string; perm: string }[]}
              overrides={(overrides ?? []) as OverrideRow[]} />
          </>
        )}
      </section>
    </main>
  );
}
