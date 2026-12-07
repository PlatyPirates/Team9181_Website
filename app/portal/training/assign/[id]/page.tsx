import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { peopleNames, requireTrn } from "@/lib/training-server";
import { shortDate } from "@/lib/training";
import { DueChip, Empty, Flag, PageHead, btnGhost, faint, muted } from "../../_components/ui";
import { TrnNav } from "../../_components/nav";
import { archiveAssignment } from "../../actions";
import { audienceText, type AssignmentRow } from "../shared";

export const metadata: Metadata = { title: "Assignment · Training" };

const STATUS: Record<string, string> = { completed: "Completed", ready: "Waiting for sign-off", in_progress: "In progress", not_started: "Not started" };

export default async function AssignmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await requireTrn(`/portal/training/assign/${id}`, ["assign", "progress"]);
  const sb = await createClient();
  const { data: row } = await sb.from("trn_assignments").select("*").eq("id", id).maybeSingle();
  if (!row) notFound();
  const a = row as AssignmentRow;
  const [{ data: st }, target] = await Promise.all([
    sb.rpc("trn_assignment_status", { p_assignment: id }),
    a.module_id
      ? sb.from("trn_modules").select("title, slug").eq("id", a.module_id).maybeSingle().then((r) => r.data && { title: r.data.title as string, href: `/portal/training/m/${r.data.slug as string}` })
      : sb.from("trn_tracks").select("title, slug").eq("id", a.track_id!).maybeSingle().then((r) => r.data && { title: r.data.title as string, href: `/portal/training/t/${r.data.slug as string}` }),
  ]);
  const rows = (st ?? []) as { member_id: string; due_on: string | null; status: string }[];
  const names = await peopleNames(sb, [a.assigned_by, ...rows.map((r) => r.member_id), a.audience_kind === "member" ? a.audience_value : null]);
  const order = ["not_started", "in_progress", "ready", "completed"];
  rows.sort((x, y) => order.indexOf(x.status) - order.indexOf(y.status) || (names[x.member_id] ?? "").localeCompare(names[y.member_id] ?? ""));
  const done = rows.filter((r) => r.status === "completed").length;
  const mine = a.assigned_by === ctx.me.id || ctx.can("all_areas");

  return (
    <main className="mx-auto max-w-[1000px] px-6 py-10">
      <Link href="/portal/training/assign" className="font-mono text-xs uppercase tracking-[0.14em] text-[color:var(--p-accent)] no-underline">← Assignments</Link>
      <PageHead eyebrowText="TRN · Assignment" title={target ? <Link href={target.href} className="hover:underline">{target.title}</Link> : "Assignment"}
        actions={mine ? (
          <form action={archiveAssignment.bind(null, id, !a.archived_at)}>
            <button type="submit" className={btnGhost}>{a.archived_at ? "Restore" : "Archive"}</button>
          </form>
        ) : undefined}>
        For {audienceText(a, names)} · {a.priority === "required" ? "required" : "recommended"}
        {a.due_on ? ` · due ${shortDate(`${a.due_on}T12:00:00`)}` : ""} · assigned by {names[a.assigned_by ?? ""] ?? "someone"} on {shortDate(a.created_at)}
        {a.note ? <><br />“{a.note}”</> : null}
      </PageHead>
      <TrnNav active="assign" ctx={ctx} />
      {a.archived_at && <p className={`mt-4 text-sm ${muted}`}>Archived {shortDate(a.archived_at)}: learners no longer see it.</p>}
      <p className={`mt-6 text-sm ${muted}`}><b className="text-[color:var(--p-text)]">{done}</b> of {rows.length} done</p>
      {rows.length ? (
        <div className="portal-surface mt-3 overflow-x-auto rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)]">
          <table className="w-full min-w-[520px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[color:var(--p-border-strong)] font-mono text-[0.62rem] uppercase tracking-[0.1em] text-[color:var(--p-accent)]">
                <th className="px-3 py-2">Learner</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Due</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.member_id} className="border-b border-[color:var(--p-border)]">
                  <td className="px-3 py-2"><Link href={`/portal/training/progress/${r.member_id}`} className="font-semibold text-[color:var(--p-text)] hover:underline">{names[r.member_id] ?? "Member"}</Link></td>
                  <td className="px-3 py-2"><Flag tone={r.status === "completed" ? "info" : r.status === "not_started" ? "warn" : "info"}>{STATUS[r.status] ?? r.status}</Flag></td>
                  <td className="px-3 py-2">{r.due_on ? <DueChip due={r.due_on} status={r.status} /> : <span className={faint}>–</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <div className="mt-3"><Empty>Nobody is in this group right now, or you can&apos;t see their progress.</Empty></div>}
    </main>
  );
}
