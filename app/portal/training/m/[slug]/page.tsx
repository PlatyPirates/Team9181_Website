import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { blockStates, cachedPublishedContent, requireTrn, signPaths } from "@/lib/training-server";
import { MODULE_COLS, levelLabel, shortDate, uploadPaths, type ModuleRow, type ProgressRow } from "@/lib/training";
import DocsBox from "@/components/portal/DocsBox";
import Player from "./Player";
import { siteIsLean } from "@/lib/cpu-meter";
import { AreaChip, DueChip, ProgressChip, btnGhost, faint, hintBox, muted } from "../../_components/ui";

export const metadata: Metadata = { title: "Training" };

export default async function ModulePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireTrn(`/portal/training/m/${slug}`);
  const sb = await createClient();
  const { data: row } = await sb.from("trn_modules").select(MODULE_COLS).eq("slug", slug).maybeSingle();
  const m = row as ModuleRow | null;
  if (!m || !m.published_version_id) notFound();
  const [v, { data: prog }, { data: editable }, { data: pre }, states, { data: mine }] = await Promise.all([
    cachedPublishedContent(sb, m),
    sb.from("trn_progress").select("*").eq("member_id", ctx.me.id).eq("module_id", m.id).maybeSingle(),
    sb.rpc("trn_can_edit", { mod: m.id }),
    m.prereqs.length ? sb.from("trn_modules").select("id, slug, title, status").in("id", m.prereqs) : Promise.resolve({ data: [] }),
    blockStates(sb, ctx.me.id, m.id),
    sb.rpc("trn_assigned_to", { uid: ctx.me.id }),
  ]);
  if (!v) notFound();
  const content = v.content;
  const assigned = ((mine ?? []) as { module_id: string | null; priority: string; due_on: string | null; status: string }[])
    .filter((a) => a.module_id === m.id && a.status !== "completed")
    .sort((a, b) => (a.priority === "required" ? 0 : 1) - (b.priority === "required" ? 0 : 1) || (a.due_on ?? "9999").localeCompare(b.due_on ?? "9999"))[0];
  const p = prog as ProgressRow | null;
  const [urls, lean] = await Promise.all([signPaths(sb, uploadPaths(content.sections)), siteIsLean()]);

  const { data: preProg } = m.prereqs.length
    ? await sb.from("trn_progress").select("module_id, status").eq("member_id", ctx.me.id).in("module_id", m.prereqs)
    : { data: [] };
  const doneIds = new Set((preProg ?? []).filter((x) => x.status === "completed").map((x) => x.module_id as string));
  const missing = ((pre ?? []) as { id: string; slug: string; title: string; status: string }[]).filter((x) => !doneIds.has(x.id) && x.status === "published");
  const hardLocked = m.prereq_mode === "hard" && missing.length > 0 && !editable && ctx.can("take");
  const live = m.status === "published";
  const track = live && ctx.can("take") && !hardLocked;

  return (
    <main className="mx-auto max-w-[1200px] px-6 py-10">
      <Link href="/portal/training" className="font-mono text-xs uppercase tracking-[0.14em] text-[color:var(--p-accent)] no-underline">← Training</Link>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">{m.areas.map((a) => <AreaChip key={a} area={a} />)}</div>
          <h1 className="mt-1 font-display text-4xl font-extrabold text-[color:var(--p-text)]">{m.title}</h1>
          {m.summary && <p className={`mt-2 max-w-2xl ${muted}`}>{m.summary}</p>}
          <p className={`mt-1 text-sm ${faint}`}>
            {levelLabel(m.level)}{m.est_minutes ? ` · about ${m.est_minutes} min` : ""} · {content.sections.length} sections · updated {shortDate(v.published_at as string)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {assigned && <DueChip due={assigned.due_on} status={assigned.status} priority={assigned.priority} />}
          {ctx.can("take") && <ProgressChip p={p} total={content.sections.length} />}
          {!!editable && <Link href={`/portal/training/edit/${m.id}`} className={btnGhost}>Edit</Link>}
        </div>
      </div>

      {!live && <p className={`${hintBox} mt-4`}>This module is {m.status === "archived" ? "archived" : "unpublished"}. Only writers can see it.</p>}
      {p?.status === "completed" && p.version_id !== m.published_version_id && (
        <p className={`${hintBox} mt-4`}>Updated since you finished it on {shortDate(p.completed_at)}. You still have credit; have a look at what&apos;s new.</p>
      )}
      {missing.length > 0 && (
        <div className={`${hintBox} mt-4`}>
          <b>{hardLocked ? "Finish these first to unlock this module:" : "Recommended first:"}</b>{" "}
          {missing.map((x, i) => (
            <span key={x.id}>{i ? ", " : ""}<Link href={`/portal/training/m/${x.slug}`} className="underline">{x.title}</Link></span>
          ))}
        </div>
      )}

      {hardLocked ? (
        <p className={`mt-6 text-sm ${muted}`}>This module opens once the modules above are completed.</p>
      ) : (
        <Player moduleId={m.id} title={m.title} sections={content.sections} urls={urls}
          startAt={p?.last_section} viewed={p?.sections_viewed} completed={p?.status === "completed"} status={p?.status} track={track}
          meId={ctx.me.id} uploadMb={ctx.uploadMb} states={states} timeTracking={!lean} />
      )}
      {!hardLocked && <DocsBox app="training" id={m.id} box="mt-8 max-w-2xl border-t border-[color:var(--p-border)] pt-4" head="font-display text-xl font-bold text-[color:var(--p-text)]" />}
    </main>
  );
}
