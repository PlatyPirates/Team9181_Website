import type { Metadata } from "next";
import { createClient } from "@/utils/supabase/server";
import { requireTrn } from "@/lib/training-server";
import { roleLabel, type Member } from "@/lib/auth";
import { AREAS } from "@/lib/training";
import AreaGrid, { type AreaPerson } from "./AreaGrid";
import { PageHead } from "../../_components/ui";
import { TrnNav } from "../../_components/nav";

export const metadata: Metadata = { title: "Areas · Training" };

type P = Member & { mentor_title: string | null; is_team_admin: boolean; is_alumni: boolean; is_drive_team: boolean; subteams: string[] | null };

/** Same as SQL trn_areas_of() without the extra grants. */
function ownAreas(p: P): string[] {
  if (p.role === "mentor" && p.mentor_title) return [p.mentor_title];
  if (p.role === "lead" && p.lead_title === "finance") return ["business"];
  if (p.role === "student" && (p.student_title === "team_captain" || p.student_title === "subteam_lead"))
    return (p.subteams ?? []).map((s) => s.trim().toLowerCase().replace(/ /g, "_"));
  return [];
}

export default async function Areas() {
  const ctx = await requireTrn("/portal/training/admin/areas", "manage_areas");
  const sb = await createClient();
  const [{ data: people }, { data: grants }] = await Promise.all([
    sb.from("profiles").select("id, full_name, username, role, lead_title, student_title, mentor_title, is_team_admin, is_alumni, is_drive_team, subteams, status")
      .eq("status", "active").in("role", ["mentor", "lead", "student"]).order("full_name"),
    sb.from("trn_member_areas").select("user_id, area"),
  ]);
  const ORDER: Record<string, number> = { mentor: 0, lead: 1, student: 2 };
  const rows: AreaPerson[] = ((people ?? []) as P[])
    .filter((p) => p.role !== "student" || p.student_title || (grants ?? []).some((g) => g.user_id === p.id))
    .sort((a, b) => (ORDER[a.role] ?? 9) - (ORDER[b.role] ?? 9) || (a.full_name || a.username).localeCompare(b.full_name || b.username))
    .map((p) => ({
      id: p.id, name: p.full_name || p.username, roleLabel: roleLabel(p), own: ownAreas(p),
      extra: (grants ?? []).filter((g) => g.user_id === p.id).map((g) => g.area as string),
    }));

  return (
    <main className="mx-auto max-w-[1400px] px-6 py-10">
      <PageHead eyebrowText="TRN · Admin" title="Areas">
        People write, publish and see progress in their own areas. Mentors get their mentor area, the Finance Lead gets Business,
        and Captains and Sub-Team Leads get their subteams. Tick a box to add another area for one person, e.g. Safety for the shop mentor.
        Leads have every area.
      </PageHead>
      <TrnNav active="areas" ctx={ctx} />
      <section className="mt-6">
        <AreaGrid people={rows} areas={AREAS} />
      </section>
    </main>
  );
}
