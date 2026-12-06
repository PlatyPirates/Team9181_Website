import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { peopleNames, requireTrn } from "@/lib/training-server";
import { MODULE_COLS, fmtMinutes, shortDate, type ModuleRow, type ProgressRow } from "@/lib/training";
import { Empty, PageHead, ProgressChip, TrnNav, faint, muted } from "../../../_components/ui";

export const metadata: Metadata = { title: "Learners · Training" };

export default async function Learners({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await requireTrn(`/portal/training/edit/${id}/learners`);
  const sb = await createClient();
  const { data: row } = await sb.from("trn_modules").select(MODULE_COLS).eq("id", id).maybeSingle();
  const m = row as ModuleRow | null;
  if (!m) notFound();
  const [{ data }, { data: v }] = await Promise.all([
    sb.from("trn_progress").select("*").eq("module_id", id).order("last_seen_at", { ascending: false }),
    m.published_version_id
      ? sb.from("trn_module_versions").select("sections:content->sections").eq("id", m.published_version_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const rows = ((data ?? []) as ProgressRow[]).filter((r) => r.member_id !== ctx.me.id || ctx.can("progress"));
  const names = await peopleNames(sb, rows.map((r) => r.member_id));
  const total = Array.isArray(v?.sections) ? v.sections.length : undefined;
  rows.sort((a, b) => (names[a.member_id] ?? "").localeCompare(names[b.member_id] ?? ""));
  const done = rows.filter((r) => r.status === "completed").length;

  return (
    <main className="mx-auto max-w-[1000px] px-6 py-10">
      <Link href={`/portal/training/m/${m.slug}`} className="font-mono text-xs uppercase tracking-[0.14em] text-[color:var(--p-accent)] no-underline">← {m.title}</Link>
      <PageHead eyebrowText="TRN · Learners" title={m.title}>
        {done} completed, {rows.length - done} in progress. You see learners in your areas and subteams.
      </PageHead>
      <TrnNav active="people" ctx={ctx} />
      {rows.length ? (
        <div className="portal-surface mt-6 overflow-x-auto rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)]">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[color:var(--p-border-strong)] font-mono text-[0.62rem] uppercase tracking-[0.1em] text-[color:var(--p-accent)]">
                <th className="px-3 py-2">Learner</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Started</th><th className="px-3 py-2">Finished</th><th className="px-3 py-2">Time</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.member_id} className="border-b border-[color:var(--p-border)]">
                  <td className="px-3 py-2"><Link href={`/portal/training/progress/${r.member_id}`} className="font-semibold text-[color:var(--p-text)] hover:underline">{names[r.member_id] ?? "Member"}</Link></td>
                  <td className="px-3 py-2"><ProgressChip p={r} total={total} /></td>
                  <td className={`px-3 py-2 ${muted}`}>{shortDate(r.started_at)}</td>
                  <td className={`px-3 py-2 ${muted}`}>{r.completed_at ? shortDate(r.completed_at) : <span className={faint}>–</span>}</td>
                  <td className={`px-3 py-2 ${muted}`}>{fmtMinutes(r.seconds_spent)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <div className="mt-6"><Empty>Nobody you can see has started this module yet.</Empty></div>}
    </main>
  );
}
