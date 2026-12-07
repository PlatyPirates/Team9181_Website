import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { loadModules, peopleNames, requireTrn } from "@/lib/training-server";
import { SUBTEAMS } from "@/lib/profile";
import { type TrackRow } from "@/lib/training";
import { DueChip, Empty, Flag, PageHead, faint, muted, panel, sectionTitle } from "../_components/ui";
import { TrnNav } from "../_components/nav";
import AssignForm from "./AssignForm";
import { audienceText, type AssignmentRow } from "./shared";

export const metadata: Metadata = { title: "Assign · Training" };

export default async function AssignPage({ searchParams }: { searchParams: Promise<{ module?: string; track?: string; archived?: string }> }) {
  const ctx = await requireTrn("/portal/training/assign", "assign");
  const sp = await searchParams;
  const sb = await createClient();
  const [mods, { data: tr }, { data: people }, { data: rows }] = await Promise.all([
    loadModules(sb, { status: ["published"] }),
    sb.from("trn_tracks").select("*").eq("status", "published").order("title"),
    sb.from("profiles").select("id, full_name, username, role, subteams").eq("status", "active").in("role", ["student", "mentor"]).order("full_name"),
    sb.from("trn_assignments").select("*").order("created_at", { ascending: false }).limit(200),
  ]);
  const tracks = (tr ?? []) as TrackRow[];
  const all = (rows ?? []) as AssignmentRow[];
  const mineOnly = !ctx.can("all_areas");
  const list = all.filter((a) => (sp.archived ? a.archived_at : !a.archived_at) && (!mineOnly || a.assigned_by === ctx.me.id));
  const names = await peopleNames(sb, [...list.map((a) => a.assigned_by), ...list.filter((a) => a.audience_kind === "member").map((a) => a.audience_value)]);
  const modById = new Map(mods.map((m) => [m.id, m]));
  const trackById = new Map(tracks.map((t) => [t.id, t]));
  const stats = new Map(await Promise.all(list.map(async (a) => {
    const { data } = await sb.rpc("trn_assignment_status", { p_assignment: a.id });
    const r = (data ?? []) as { status: string; due_on: string | null }[];
    return [a.id, { total: r.length, done: r.filter((x) => x.status === "completed").length }] as const;
  })));
  const me = (people ?? []).find((p) => p.id === ctx.me.id);
  const isStudent = ctx.me.role === "student";

  return (
    <main className="mx-auto max-w-[1000px] px-6 py-10">
      <PageHead eyebrowText="TRN · Assign" title="Assign training">
        Give a module or track to a person, a subteam or a group, with an optional due date. They see it on their Training home and get an alert.
      </PageHead>
      <TrnNav active="assign" ctx={ctx} />
      <section className={`${panel} mt-6`}>
        <h2 className={sectionTitle}>New assignment</h2>
        <AssignForm
          defaultTarget={sp.module ? `m:${sp.module}` : sp.track ? `t:${sp.track}` : ""}
          modules={mods.map((m) => ({ id: m.id, title: m.title }))}
          tracks={tracks.map((t) => ({ id: t.id, title: t.title }))}
          people={(people ?? []).filter((p) => p.id !== ctx.me.id).map((p) => ({ id: p.id as string, name: ((p.full_name as string) || (p.username as string)), role: p.role as string, subteams: (p.subteams as string[] | null) ?? [] }))}
          subteams={[...SUBTEAMS]}
          limitTo={isStudent ? ((me?.subteams as string[] | null) ?? []) : null}
        />
        {isStudent && <p className={`mt-2 text-xs ${faint}`}>As a Captain or Sub-Team Lead you can assign to your own subteam or someone on it.</p>}
      </section>

      <section className="mt-8">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className={sectionTitle}>{sp.archived ? "Archived" : mineOnly ? "Your assignments" : "Assignments"}</h2>
          <Link href={sp.archived ? "/portal/training/assign" : "/portal/training/assign?archived=1"} className="text-sm text-[color:var(--p-accent)]">
            {sp.archived ? "← Current" : "Archived →"}
          </Link>
        </div>
        {list.length ? (
          <ul className="mt-3 grid gap-2">
            {list.map((a) => {
              const s = stats.get(a.id) ?? { total: 0, done: 0 };
              const target = a.module_id ? modById.get(a.module_id)?.title : trackById.get(a.track_id ?? "")?.title;
              return (
                <li key={a.id} className={panel}>
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/portal/training/assign/${a.id}`} className="font-semibold text-[color:var(--p-text)] hover:underline">{target ?? "(unpublished)"}</Link>
                    {a.track_id && <Flag tone="info">Track</Flag>}
                    <span className={`text-sm ${muted}`}>→ {audienceText(a, names)}</span>
                    {a.priority === "recommended" && <Flag tone="info">Recommended</Flag>}
                    {a.due_on && <DueChip due={a.due_on} status={s.total && s.done === s.total ? "completed" : "open"} />}
                  </div>
                  <p className={`mt-1 text-sm ${muted}`}>
                    {s.done} of {s.total} done{!mineOnly && a.assigned_by ? ` · by ${names[a.assigned_by] ?? "someone"}` : ""}
                  </p>
                </li>
              );
            })}
          </ul>
        ) : <div className="mt-3"><Empty>{sp.archived ? "Nothing archived." : "No assignments yet."}</Empty></div>}
      </section>
    </main>
  );
}
