import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { requirePur, waitingCounts } from "@/lib/purchases-server";
import { roleLabel, type Member } from "@/lib/auth";
import { fundingRoleKey } from "@/lib/funding";
import { money } from "@/lib/purchases";
import { PeopleGrid, RoleGrid, type OverrideRow, type PermDef, type PersonRow } from "./PermGrids";
import { PageHead, PurNav, muted, sectionTitle } from "../_components/ui";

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
    <main className="mx-auto max-w-[1600px] px-6 py-10">
      <PageHead eyebrowText="BUY · Admin" title="Permissions">
        Each role has defaults. Override any permission for one person in the People tab. Changes apply right away.
      </PageHead>
      <PurNav active="permissions" can={ctx.can} waiting={waiting} />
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
    </main>
  );
}
