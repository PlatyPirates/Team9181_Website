import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { canSeeOthers, requireTrn } from "@/lib/training-server";
import { fmtMinutes, shortDate, type ProgressRow } from "@/lib/training";
import { SUBTEAMS } from "@/lib/profile";
import { Empty, PageHead, btnGhost, faint, inputBase, muted } from "../_components/ui";
import { TrnNav } from "../_components/nav";
import ParentAlerts from "./ParentAlerts";

export const metadata: Metadata = { title: "Progress · Training" };

interface Person { id: string; full_name: string | null; username: string; subteams: string[] | null; role: string }

export default async function ProgressPeople({ searchParams }: { searchParams: Promise<{ subteam?: string; q?: string }> }) {
  const ctx = await requireTrn("/portal/training/progress");
  if (!canSeeOthers(ctx)) redirect("/portal/training/progress/me");
  const sp = await searchParams;
  const sb = await createClient();

  let people: Person[] = [];
  if (ctx.can("progress")) {
    const { data } = await sb.from("profiles").select("id, full_name, username, subteams, role").eq("status", "active").eq("role", "student").order("full_name");
    people = (data ?? []) as Person[];
  }
  if (ctx.isGuardian) {
    const { data: links } = await sb.from("guardian_links").select("student_id").eq("parent_id", ctx.me.id);
    const ids = (links ?? []).map((l) => l.student_id as string).filter((x) => !people.some((p) => p.id === x));
    if (ids.length) {
      const { data } = await sb.from("profiles").select("id, full_name, username, subteams, role").in("id", ids);
      people = [...people, ...((data ?? []) as Person[])];
    }
  }
  const { data: prog } = await sb.from("trn_progress").select("member_id, module_id, status, seconds_spent, last_seen_at")
    .in("member_id", people.length ? people.map((p) => p.id) : ["00000000-0000-0000-0000-000000000000"]);
  const stats = new Map<string, { done: number; going: number; secs: number; last: string | null }>();
  for (const r of (prog ?? []) as Pick<ProgressRow, "member_id" | "status" | "seconds_spent" | "last_seen_at">[]) {
    const s = stats.get(r.member_id) ?? { done: 0, going: 0, secs: 0, last: null };
    if (r.status === "completed") s.done++; else s.going++;
    s.secs += r.seconds_spent;
    if (!s.last || r.last_seen_at > s.last) s.last = r.last_seen_at;
    stats.set(r.member_id, s);
  }
  const q = (sp.q ?? "").trim().toLowerCase();
  const shown = people.filter((p) =>
    (!sp.subteam || (p.subteams ?? []).includes(sp.subteam)) &&
    (!q || `${p.full_name ?? ""} ${p.username}`.toLowerCase().includes(q)));

  return (
    <main className="mx-auto max-w-[1100px] px-6 py-10">
      <PageHead eyebrowText="TRN · Progress" title={ctx.can("progress") ? "Learner progress" : "My students"}
        actions={<a href="/portal/training/progress/export" download className={btnGhost}>Download CSV</a>}>
        {ctx.can("progress")
          ? ctx.can("all_areas")
            ? "Every student's training. Open someone to see each module."
            : "Students' training on modules in your areas, plus everything for students in your subteams."
          : "Your students' training progress."}
      </PageHead>
      <TrnNav active="people" ctx={ctx} />
      {ctx.isGuardian && <ParentAlerts memberId={ctx.me.id} />}

      {ctx.can("progress") && (
        <form className="mt-5 flex flex-wrap items-end gap-2" role="search">
          <input name="q" defaultValue={sp.q ?? ""} placeholder="Find a student" className={`${inputBase} min-w-[200px]`} aria-label="Name" />
          <select name="subteam" defaultValue={sp.subteam ?? ""} className={inputBase} aria-label="Subteam">
            <option value="">All subteams</option>
            {SUBTEAMS.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <button type="submit" className={btnGhost}>Filter</button>
        </form>
      )}

      {shown.length ? (
        <div className="portal-surface mt-5 overflow-x-auto rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)]">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[color:var(--p-border-strong)] font-mono text-[0.62rem] uppercase tracking-[0.1em] text-[color:var(--p-accent)]">
                <th className="px-3 py-2">Student</th><th className="px-3 py-2">Subteams</th><th className="px-3 py-2">Completed</th><th className="px-3 py-2">In progress</th><th className="px-3 py-2">Time</th><th className="px-3 py-2">Last active</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => {
                const s = stats.get(p.id);
                return (
                  <tr key={p.id} className="border-b border-[color:var(--p-border)]">
                    <td className="px-3 py-2"><Link href={`/portal/training/progress/${p.id}`} className="font-semibold text-[color:var(--p-text)] hover:underline">{p.full_name || p.username}</Link></td>
                    <td className={`px-3 py-2 ${muted}`}>{(p.subteams ?? []).join(", ") || <span className={faint}>–</span>}</td>
                    <td className="px-3 py-2 tabular-nums">{s?.done ?? 0}</td>
                    <td className="px-3 py-2 tabular-nums">{s?.going ?? 0}</td>
                    <td className={`px-3 py-2 ${muted}`}>{s ? fmtMinutes(s.secs) : "–"}</td>
                    <td className={`px-3 py-2 ${muted}`}>{s?.last ? shortDate(s.last) : <span className={faint}>Not started</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <div className="mt-5"><Empty>{people.length ? "Nobody matches." : "No students to show yet."}</Empty></div>}
    </main>
  );
}
