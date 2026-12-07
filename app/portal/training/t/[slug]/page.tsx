import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { loadModules, myProgress, requireTrn } from "@/lib/training-server";
import { isPast, levelLabel, trackSteps, type BadgeRow, type TrackItem, type TrackRow } from "@/lib/training";
import { renewTrack } from "../../actions";
import { AreaChip, BadgeChip, DueChip, Flag, ProgressChip, btnCta, btnGhost, errorBox, hintBox, muted } from "../../_components/ui";

export const metadata: Metadata = { title: "Track · Training" };

export default async function TrackPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string; renewing?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const ctx = await requireTrn(`/portal/training/t/${slug}`);
  const sb = await createClient();
  const { data: t } = await sb.from("trn_tracks").select("*").eq("slug", slug).maybeSingle();
  if (!t) notFound();
  const track = t as TrackRow;
  const [{ data: items }, prog, { data: can }, { data: mine }, { data: badge }, { data: myBadge }] = await Promise.all([
    sb.from("trn_track_items").select("*").eq("track_id", track.id).order("position"),
    myProgress(sb, ctx.me.id),
    sb.rpc("trn_can_manage_track", { tr: track.id }),
    sb.rpc("trn_assigned_to", { uid: ctx.me.id }),
    track.badge_id ? sb.from("trn_badges").select("*").eq("id", track.badge_id).maybeSingle() : Promise.resolve({ data: null }),
    track.badge_id ? sb.from("trn_member_badges").select("expires_at, awarded_at").eq("badge_id", track.badge_id).eq("member_id", ctx.me.id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const b = badge as BadgeRow | null;
  const held = myBadge as { expires_at: string | null; awarded_at: string } | null;
  const renewable = !!held?.expires_at && isPast(held.expires_at, 30);
  const list = (items ?? []) as TrackItem[];
  const mods = await loadModules(sb, { ids: list.map((i) => i.module_id), status: ["published"] });
  const byId = new Map(mods.map((m) => [m.id, m]));
  const steps = trackSteps(list.filter((i) => byId.has(i.module_id)), track.sequential, (id) => prog.get(id)?.status);
  const required = steps.filter((s) => s.required);
  const done = required.filter((s) => s.status === "completed").length;
  const assigned = ((mine ?? []) as { track_id: string | null; priority: string; due_on: string | null; status: string }[]).find((a) => a.track_id === track.id);
  const next = steps.find((s) => !s.locked && s.status !== "completed");

  return (
    <main className="mx-auto max-w-[900px] px-6 py-10">
      <Link href="/portal/training/catalog" className="font-mono text-xs uppercase tracking-[0.14em] text-[color:var(--p-accent)] no-underline">← Catalog</Link>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">{track.areas.map((a) => <AreaChip key={a} area={a} />)}<Flag tone="info">Track</Flag></div>
      <h1 className="mt-1 font-display text-4xl font-extrabold text-[color:var(--p-text)]">{track.title}</h1>
      {track.summary && <p className={`mt-2 max-w-2xl ${muted}`}>{track.summary}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
        <span className="text-[color:var(--p-text)]"><b>{done}</b> of {required.length} required modules done</span>
        {assigned && <DueChip due={assigned.due_on} status={assigned.status} priority={assigned.priority} />}
        {track.status !== "published" && <Flag tone="warn">{track.status}</Flag>}
        {!!can && <Link href={`/portal/training/tracks/${track.id}`} className={btnGhost}>Edit track</Link>}
      </div>
      {sp.error && <p className={`${errorBox} mt-3`}>{sp.error}</p>}
      {sp.renewing && <p className={`${hintBox} mt-3`}>Renewal started: redo the required modules below and the badge renews when they&apos;re all done.</p>}
      {b && (
        <div className="portal-surface mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-3">
          <BadgeChip badge={b} expiresAt={held?.expires_at} />
          <span className={`text-sm ${muted}`}>
            {held ? (renewable ? "Your badge needs renewing." : "You have this badge.") : `Finish the required modules to earn this badge${b.valid_days ? ` (valid ${b.valid_days} days)` : ""}.`}
          </span>
          {held && renewable && ctx.can("take") && (
            <form action={renewTrack.bind(null, track.id)}><button type="submit" className={btnCta}>Renew</button></form>
          )}
        </div>
      )}
      <div className="mt-3 h-[8px] max-w-md overflow-hidden rounded-full bg-[color:var(--p-border)]">
        <div className="h-full rounded-full bg-[#2f6b3a]" style={{ width: `${required.length ? Math.round((done / required.length) * 100) : 0}%` }} />
      </div>

      <ol className="mt-8 grid gap-3">
        {steps.map((s, n) => {
          const m = byId.get(s.module_id)!;
          const blocker = s.blockedBy ? byId.get(s.blockedBy) : null;
          return (
            <li key={s.module_id} className={`portal-surface flex gap-3 rounded-xl border p-4 ${s.module_id === next?.module_id ? "border-[color:var(--p-cta-bg)]" : "border-[color:var(--p-border)]"} bg-[color:var(--p-surface)] ${s.locked ? "opacity-60" : ""}`}>
              <span className={`grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold ${s.status === "completed" ? "bg-[#2f6b3a] text-white" : "border border-[color:var(--p-border-strong)] text-[color:var(--p-text-muted)]"}`}>
                {s.status === "completed" ? "✓" : s.locked ? "🔒" : n + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  {s.locked ? <b className="text-[color:var(--p-text)]">{m.title}</b>
                    : <Link href={`/portal/training/m/${m.slug}`} className="font-semibold text-[color:var(--p-text)] hover:underline">{m.title}</Link>}
                  {!s.required && <Flag tone="info">Optional</Flag>}
                </div>
                <p className={`text-sm ${muted}`}>{levelLabel(m.level)}{m.est_minutes ? ` · about ${m.est_minutes} min` : ""}{m.summary ? ` · ${m.summary}` : ""}</p>
                {s.locked && blocker && <p className={`mt-1 text-xs ${muted}`}>Opens after you finish {blocker.title}.</p>}
              </div>
              {ctx.can("take") && !s.locked && <div className="shrink-0"><ProgressChip p={prog.get(s.module_id)} total={m.section_ids.length} /></div>}
            </li>
          );
        })}
      </ol>
      {!steps.length && <p className={`mt-6 ${muted}`}>This track has no modules yet.</p>}
    </main>
  );
}
