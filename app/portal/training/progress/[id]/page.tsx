import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { loadModules, memberBadges, myProgress, peopleNames, publishedContent, requireTrn, type ClaimRow } from "@/lib/training-server";
import { fmtMinutes, shortDate } from "@/lib/training";
import { sectionCounts } from "../../_components/data";
import { AreaChip, BadgeChip, DueChip, Empty, Flag, PageHead, ProgressChip, faint, muted, panel, sectionTitle } from "../../_components/ui";
import { TrnNav } from "../../_components/nav";
import SignNow from "./SignNow";
import ResetQuiz from "./ResetQuiz";

export const metadata: Metadata = { title: "Progress · Training" };

type WorkItem =
  | { kind: "task"; id: string; title: string; claim: ClaimRow | undefined }
  | { kind: "quiz"; id: string; title: string; pass: number; max: number | null; res: { score: number; passed: boolean; tries: number } | undefined };

export default async function PersonProgress({ params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params;
  const ctx = await requireTrn(`/portal/training/progress/${raw}`);
  const id = raw === "me" ? ctx.me.id : raw;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const self = id === ctx.me.id;
  if (self && !ctx.can("take")) redirect("/portal/training");
  const sb = await createClient();
  const { data: person } = await sb.from("profiles").select("id, full_name, username").eq("id", id).maybeSingle();
  if (!person) notFound();
  const [mods, prog] = await Promise.all([loadModules(sb, { status: ["published", "archived"] }), myProgress(sb, id)]);
  if (!self && !prog.size && !ctx.can("progress") && !ctx.isGuardian) notFound();
  const counts = sectionCounts(mods);
  const rows = mods.filter((m) => prog.has(m.id))
    .sort((a, b) => (prog.get(b.id)!.last_seen_at).localeCompare(prog.get(a.id)!.last_seen_at));
  const done = rows.filter((m) => prog.get(m.id)!.status === "completed");
  const going = rows.filter((m) => prog.get(m.id)!.status !== "completed");
  const secs = rows.reduce((s, m) => s + prog.get(m.id)!.seconds_spent, 0);
  const name = (person.full_name as string) || (person.username as string);

  // Assignments, quiz results and hands-on tasks.
  const { data: asg } = await sb.rpc("trn_assigned_to", { uid: id });
  const assigned = ((asg ?? []) as { assignment_id: string; module_id: string | null; track_id: string | null; priority: string; due_on: string | null; status: string }[])
    .sort((a, b) => (a.status === "completed" ? 1 : 0) - (b.status === "completed" ? 1 : 0) || (a.due_on ?? "9999").localeCompare(b.due_on ?? "9999"));
  const trackIds = assigned.map((a) => a.track_id).filter(Boolean) as string[];
  const { data: tracks } = trackIds.length ? await sb.from("trn_tracks").select("id, title, slug").in("id", trackIds) : { data: [] };
  const trackById = new Map((tracks ?? []).map((t) => [t.id as string, t as { title: string; slug: string }]));
  const modById = new Map(mods.map((m) => [m.id, m]));
  const workIds = Array.from(new Set([...going.map((m) => m.id), ...assigned.map((a) => a.module_id).filter((x): x is string => !!x && modById.get(x)?.status === "published")]));
  const [contents, { data: claimRows }, { data: atts }, signable] = await Promise.all([
    Promise.all(workIds.map(async (mid) => [mid, await publishedContent(sb, mid)] as const)),
    sb.from("trn_task_claims").select("*").eq("member_id", id).order("claimed_at", { ascending: false }),
    sb.from("trn_quiz_attempts").select("module_id, block_id, score, passed").eq("member_id", id).not("submitted_at", "is", null),
    self ? Promise.resolve([] as string[]) : Promise.all(workIds.map(async (mid) => ((await sb.rpc("trn_can_signoff", { learner: id, mod: mid })).data ? mid : null)))
      .then((x) => x.filter(Boolean) as string[]),
  ]);
  const latest = new Map<string, ClaimRow>();
  for (const c of (claimRows ?? []) as ClaimRow[]) if (!latest.has(`${c.module_id}:${c.block_id}`)) latest.set(`${c.module_id}:${c.block_id}`, c);
  const deciders = await peopleNames(sb, Array.from(latest.values()).map((c) => c.decided_by));
  const best = new Map<string, { score: number; passed: boolean; tries: number }>();
  for (const a of atts ?? []) {
    const k = `${a.module_id}:${a.block_id}`;
    const b = best.get(k) ?? { score: 0, passed: false, tries: 0 };
    best.set(k, { score: Math.max(b.score, Number(a.score ?? 0)), passed: b.passed || !!a.passed, tries: b.tries + 1 });
  }
  const work = contents.flatMap(([mid, c]) => {
    const m = modById.get(mid);
    if (!m || !c) return [];
    const items = c.content.sections.flatMap((s) => s.blocks).flatMap((b): WorkItem[] =>
      b.type === "task" ? [{ kind: "task" as const, id: b.id, title: b.title || "Hands-on task", claim: latest.get(`${mid}:${b.id}`) }]
      : b.type === "quiz" && b.mode === "graded" ? [{ kind: "quiz" as const, id: b.id, title: b.title || "Quiz", pass: b.pass_pct, max: b.max_attempts ?? null, res: best.get(`${mid}:${b.id}`) }]
      : []);
    return items.length ? [{ m, items }] : [];
  });
  const canSign = new Set(signable);
  const badges = await memberBadges(sb, [id]);

  const list = (items: typeof rows) => (
    <div className="portal-surface mt-3 overflow-x-auto rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)]">
      <table className="w-full min-w-[600px] border-collapse text-left text-sm">
        <tbody>
          {items.map((m) => {
            const p = prog.get(m.id)!;
            return (
              <tr key={m.id} className="border-b border-[color:var(--p-border)]">
                <td className="px-3 py-2">
                  <Link href={`/portal/training/m/${m.slug}`} className="font-semibold text-[color:var(--p-text)] hover:underline">{m.title}</Link>
                  <div className="mt-1 flex flex-wrap gap-1">{m.areas.map((a) => <AreaChip key={a} area={a} />)}</div>
                </td>
                <td className="px-3 py-2"><ProgressChip p={p} total={counts[m.id]} /></td>
                <td className={`px-3 py-2 ${muted}`}>{p.completed_at ? `Finished ${shortDate(p.completed_at)}` : `Started ${shortDate(p.started_at)}`}</td>
                <td className={`px-3 py-2 ${muted}`}>{fmtMinutes(p.seconds_spent)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <main className="mx-auto max-w-[1000px] px-6 py-10">
      <PageHead eyebrowText="TRN · Progress" title={self ? "My progress" : name}>
        {self ? "Everything you've started or finished." : `${name}'s training${ctx.can("all_areas") ? "" : " that you can see"}.`}
      </PageHead>
      <TrnNav active={self ? "mine" : "people"} ctx={ctx} />
      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        <div className={panel}><div className={`text-xs ${muted}`}>Completed</div><div className="font-display text-3xl font-bold text-[color:var(--p-text)]">{done.length}</div></div>
        <div className={panel}><div className={`text-xs ${muted}`}>In progress</div><div className="font-display text-3xl font-bold text-[color:var(--p-text)]">{going.length}</div></div>
        <div className={panel}><div className={`text-xs ${muted}`}>Time spent</div><div className="font-display text-3xl font-bold text-[color:var(--p-text)]">{Math.round(secs / 60)} min</div></div>
      </div>
      {badges.length > 0 && (
        <section className="mt-8">
          <h2 className={sectionTitle}>Badges</h2>
          <div className="mt-3 flex flex-wrap gap-4">{badges.map((b) => <BadgeChip key={b.badge_id} badge={b.badge} expiresAt={b.expires_at} />)}</div>
        </section>
      )}
      {assigned.length > 0 && (
        <section className="mt-8">
          <h2 className={sectionTitle}>Assigned</h2>
          <ul className="mt-3 grid gap-1.5">
            {assigned.map((a) => {
              const m = a.module_id ? modById.get(a.module_id) : null;
              const t = a.track_id ? trackById.get(a.track_id) : null;
              const href = m ? `/portal/training/m/${m.slug}` : t ? `/portal/training/t/${t.slug}` : "#";
              return (
                <li key={a.assignment_id} className="flex flex-wrap items-center gap-2 text-sm">
                  <Link href={href} className="font-semibold text-[color:var(--p-text)] hover:underline">{m?.title ?? t?.title ?? "Training"}</Link>
                  {t && <Flag tone="info">Track</Flag>}
                  {a.priority === "recommended" && <Flag tone="info">Recommended</Flag>}
                  <DueChip due={a.due_on} status={a.status} priority={a.priority} />
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {work.length > 0 && (
        <section className="mt-8">
          <h2 className={sectionTitle}>Quizzes and hands-on tasks</h2>
          <div className="mt-3 grid gap-3">
            {work.map(({ m, items }) => (
              <div key={m.id} className={panel}>
                <Link href={`/portal/training/m/${m.slug}`} className="font-semibold text-[color:var(--p-text)] hover:underline">{m.title}</Link>
                <ul className="mt-2 grid gap-1.5 text-sm">
                  {items.map((it) => (
                    <li key={it.id} className="flex flex-wrap items-center gap-2">
                      <span className={muted}>{it.kind === "quiz" ? "Quiz" : "Task"}:</span>
                      <span className="text-[color:var(--p-text)]">{it.title}</span>
                      {it.kind === "quiz" ? (
                        it.res ? <>
                          <Flag tone={it.res.passed ? "info" : "warn"}>{it.res.passed ? "Passed" : "Not passed"} · best {Math.round(it.res.score)}% · {it.res.tries} tr{it.res.tries === 1 ? "y" : "ies"}</Flag>
                          {!it.res.passed && it.max && canSign.has(m.id) && <ResetQuiz learnerId={id} moduleId={m.id} blockId={it.id} />}
                        </>
                          : <Flag tone="info">Not taken</Flag>
                      ) : it.claim?.status === "approved" ? (
                        <Flag tone="info">Signed off{it.claim.decided_by && deciders[it.claim.decided_by] ? ` by ${deciders[it.claim.decided_by]}` : ""} {shortDate(it.claim.decided_at)}</Flag>
                      ) : (
                        <>
                          <Flag tone={it.claim?.status === "pending" ? "warn" : it.claim?.status === "sent_back" ? "bad" : "info"}>
                            {it.claim?.status === "pending" ? "Waiting for sign-off" : it.claim?.status === "sent_back" ? "Sent back" : "Not done yet"}
                          </Flag>
                          {canSign.has(m.id) && <SignNow learnerId={id} moduleId={m.id} blockId={it.id} pending={it.claim?.status === "pending"} />}
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}
      {going.length > 0 && (<section className="mt-8"><h2 className={sectionTitle}>In progress</h2>{list(going)}</section>)}
      {done.length > 0 && (<section className="mt-8"><h2 className={sectionTitle}>Completed</h2>{list(done)}</section>)}
      {!rows.length && <div className="mt-8"><Empty>{self ? <>Nothing yet. <Link href="/portal/training/catalog" className="underline">Find a module</Link> to start.</> : "No training started yet."}</Empty></div>}
      <p className={`mt-6 text-xs ${faint}`}>Time is an estimate: it counts while the module is open and in use.</p>
    </main>
  );
}
