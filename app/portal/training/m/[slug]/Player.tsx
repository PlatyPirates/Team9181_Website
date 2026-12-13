"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { SectionBody, type UrlMap } from "@/components/training/Blocks";
import { PlayProvider, type BlockStates, type ClaimState, type PlayCtx, type QuizState } from "@/components/training/Interactive";
import type { Section } from "@/lib/training";
import { createClient } from "@/utils/supabase/client";

// Progress pings go from the browser straight to Supabase (the database
// functions check who's calling), so they cost the website no server time.
let sbClient: ReturnType<typeof createClient> | null = null;
const sb = () => (sbClient ??= createClient());
const heartbeat = (mod: string, seconds: number) =>
  sb().rpc("trn_heartbeat", { mod, p_seconds: Math.max(0, Math.min(90, Math.round(seconds))) }).then(() => undefined, () => undefined);
const viewSection = async (mod: string, sectionId: string): Promise<{ status: string | null }> => {
  const { data } = await sb().rpc("trn_view_section", { mod, p_section: sectionId });
  return { status: (data as string | null) ?? null };
};

/**
 * Steps a learner through a module one section at a time. A section counts as
 * viewed once it has been open a few seconds and scrolled to the bottom; the
 * module completes when every section is viewed, every graded quiz is passed and
 * every hands-on task is signed off ("ready" = only sign-offs left). Time on task is reported every
 * 30s while the tab is visible and the learner has done something in the last 2 min.
 */
export default function Player({
  moduleId, title, sections, urls, startAt, viewed: viewed0, completed: completed0, status: status0, track, previewBanner, timeTracking = true,
  mode: modeIn, meId = "", uploadMb = 10, states: states0,
}: {
  moduleId: string;
  title: string;
  sections: Section[];
  urls: UrlMap;
  startAt?: string | null;
  viewed?: string[];
  completed?: boolean;
  status?: string | null;
  /** live = graded attempts; preview = editor preview, graded locally; off = read only. Defaults from track. */
  mode?: PlayCtx["mode"];
  meId?: string;
  uploadMb?: number;
  states?: BlockStates;
  /** Record progress (false in the editor preview and for people who can't take training). */
  track: boolean;
  previewBanner?: React.ReactNode;
  /** False in low-power mode (daily CPU budget reached): no time-on-task pings. */
  timeTracking?: boolean;
}) {
  const first = Math.max(0, sections.findIndex((s) => s.id === startAt));
  const [idx, setIdx] = useState(first);
  const [viewed, setViewed] = useState<Set<string>>(() => new Set(viewed0 ?? []));
  const [completed, setCompleted] = useState(!!completed0 || status0 === "completed");
  const [ready, setReady] = useState(status0 === "ready");
  const [justDone, setJustDone] = useState(false);
  const [states, setStates] = useState<BlockStates>(() => states0 ?? { quiz: {}, claim: {} });
  const mode: PlayCtx["mode"] = modeIn ?? (track ? "live" : "off");
  const endRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const lastActive = useRef(0);
  const section = sections[idx];

  const onStatus = (st: string | null | undefined) => {
    if (st === "completed") { setReady(false); setCompleted((was) => { if (!was) setJustDone(true); return true; }); }
    else if (st === "ready") setReady(true);
    else if (st === "in_progress") setReady(false);
  };
  const onStatusRef = useRef(onStatus);
  useEffect(() => { onStatusRef.current = onStatus; });

  // Things to finish besides reading: graded quizzes and hands-on tasks.
  const reqs = useMemo(() => sections.flatMap((s, i) => s.blocks.flatMap((b) =>
    (b.type === "quiz" && b.mode === "graded") || b.type === "task"
      ? [{ id: b.id, kind: b.type, title: (b.type === "quiz" || b.type === "task") ? b.title : "", section: i }] : [])), [sections]);
  const reqDone = (r: { id: string; kind: string }) =>
    r.kind === "quiz" ? !!states.quiz[r.id]?.passed : states.claim[r.id]?.status === "approved";

  const ctx: PlayCtx = {
    mode, moduleId, meId, uploadMb, states,
    setQuiz: (id: string, q: QuizState) => setStates((x) => ({ ...x, quiz: { ...x.quiz, [id]: q } })),
    setClaim: (id: string, c: ClaimState) => setStates((x) => ({ ...x, claim: { ...x.claim, [id]: c } })),
    onStatus,
  };

  // Mark the section viewed: open 3s + reached the end.
  useEffect(() => {
    if (!track || !section) return;
    let timeUp = false;
    let seenEnd = false;
    let sent = false;
    const send = () => {
      if (sent || !timeUp || !seenEnd) return;
      sent = true;
      setViewed((v) => new Set(v).add(section.id));
      void viewSection(moduleId, section.id).then((r) => onStatusRef.current(r.status));
    };
    const t = setTimeout(() => { timeUp = true; send(); }, 3000);
    const el = endRef.current;
    const io = el ? new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { seenEnd = true; send(); } }) : null;
    if (el && io) io.observe(el);
    return () => { clearTimeout(t); io?.disconnect(); };
  }, [track, moduleId, section]);

  // Time on task.
  useEffect(() => {
    if (!track || !timeTracking) return;
    const bump = () => { lastActive.current = Date.now(); };
    bump();
    const evs = ["pointerdown", "keydown", "scroll", "pointermove"] as const;
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    // Count active 30s ticks locally and send them in one call every 90s
    // (the most one call may add), or when the tab is hidden / page left.
    let pending = 0;
    const flush = () => { if (pending > 0) { void heartbeat(moduleId, pending); pending = 0; } };
    const iv = setInterval(() => {
      if (document.visibilityState === "visible" && Date.now() - lastActive.current < 120_000) pending += 30;
      if (pending >= 90) flush();
    }, 30_000);
    const onVis = () => { if (document.visibilityState === "hidden") flush(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { evs.forEach((e) => window.removeEventListener(e, bump)); clearInterval(iv); document.removeEventListener("visibilitychange", onVis); flush(); };
  }, [track, timeTracking, moduleId]);

  const go = (i: number) => {
    setIdx(i);
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  if (!section) return <p className="mt-6 text-[color:var(--p-text-muted)]">This module has no sections yet.</p>;
  const doneCount = sections.filter((s) => viewed.has(s.id)).length + reqs.filter(reqDone).length;
  const pct = Math.round((doneCount / (sections.length + reqs.length)) * 100);

  return (
    <div ref={topRef} className="mt-6 grid scroll-mt-24 gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="lg:sticky lg:top-24 lg:self-start">
        <div className="portal-surface rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-3">
          <div className="flex items-center justify-between gap-2 font-mono text-[0.62rem] uppercase tracking-[0.12em] text-[color:var(--p-accent)]">
            <span>Sections</span><span>{completed ? "Done" : `${pct}%`}</span>
          </div>
          <div className="mt-2 h-[6px] overflow-hidden rounded-full bg-[color:var(--p-border)]">
            <div className={`h-full rounded-full ${completed ? "bg-[#2f6b3a]" : "bg-[color:var(--p-cta-bg)]"}`} style={{ width: `${completed ? 100 : pct}%` }} />
          </div>
          <ol className="mt-3 grid gap-0.5">
            {sections.map((s, i) => (
              <li key={s.id}>
                <button type="button" onClick={() => go(i)} aria-current={i === idx ? "step" : undefined}
                  className={`flex w-full items-start gap-2 rounded px-2 py-1.5 text-left text-sm ${i === idx ? "bg-[color:var(--p-hint-bg)] font-semibold text-[color:var(--p-text)]" : "text-[color:var(--p-text-muted)] hover:bg-[color:var(--p-hint-bg)]"}`}>
                  <span className={`mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border text-[0.6rem] ${viewed.has(s.id) ? "border-[#2f6b3a] bg-[#2f6b3a] text-white" : "border-[color:var(--p-border-strong)]"}`} aria-hidden>
                    {viewed.has(s.id) ? "✓" : ""}
                  </span>
                  <span>{s.title}</span>
                </button>
              </li>
            ))}
          </ol>
          {reqs.length > 0 && (
            <>
              <div className="mt-3 border-t border-[color:var(--p-border)] pt-2 font-mono text-[0.62rem] uppercase tracking-[0.12em] text-[color:var(--p-accent)]">Also needed</div>
              <ul className="mt-1 grid gap-0.5">
                {reqs.map((r) => {
                  const ok = reqDone(r);
                  const waiting = r.kind === "task" && states.claim[r.id]?.status === "pending";
                  return (
                    <li key={r.id}>
                      <button type="button" onClick={() => go(r.section)}
                        className="flex w-full items-start gap-2 rounded px-2 py-1 text-left text-xs text-[color:var(--p-text-muted)] hover:bg-[color:var(--p-hint-bg)]">
                        <span aria-hidden className={`mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border text-[0.6rem] ${ok ? "border-[#2f6b3a] bg-[#2f6b3a] text-white" : waiting ? "border-[#b45309] text-[#b45309]" : "border-[color:var(--p-border-strong)]"}`}>
                          {ok ? "✓" : waiting ? "…" : ""}
                        </span>
                        <span>{r.kind === "quiz" ? "Pass" : "Sign-off"}: {r.title || (r.kind === "quiz" ? "Quiz" : "Hands-on task")}{waiting ? " (waiting)" : ""}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      </aside>

      <article className="portal-surface min-w-0 rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-5 sm:p-8">
        {previewBanner}
        {ready && !completed && mode === "live" && (
          <div className="mb-4 rounded-lg border border-[#b45309]/40 bg-[#b45309]/10 p-3 text-sm text-[color:var(--p-text)]" role="status">
            Nearly there: you&apos;ve done everything else. This module completes when a mentor signs off your hands-on work.
          </div>
        )}
        {justDone && (
          <div className="mb-4 rounded-lg border border-[#2f6b3a]/40 bg-[#2f6b3a]/10 p-3 text-sm text-[color:var(--p-text)]" role="status">
            🎉 You finished <b>{title}</b>. It now shows as completed in My training.
          </div>
        )}
        <span className="font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">Section {idx + 1} of {sections.length}</span>
        <h2 className="mt-1 font-display text-3xl font-bold text-[color:var(--p-text)]">{section.title}</h2>
        <PlayProvider value={ctx}>
          <SectionBody blocks={section.blocks} urls={urls} />
        </PlayProvider>
        {!section.blocks.length && <p className="mt-4 text-sm text-[color:var(--p-text-faint)]">This section is empty.</p>}
        <div ref={endRef} className="h-px" aria-hidden />
        <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-[color:var(--p-border)] pt-4">
          <button type="button" onClick={() => go(idx - 1)} disabled={idx === 0}
            className="rounded border border-[color:var(--p-border-strong)] px-3 py-2 text-sm text-[color:var(--p-text)] hover:bg-[color:var(--p-hint-bg)] disabled:opacity-40">← Back</button>
          {idx < sections.length - 1 ? (
            <button type="button" onClick={() => go(idx + 1)}
              className="rounded border-2 border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] px-4 py-2 text-sm font-bold text-[color:var(--p-cta-text)] hover:bg-[color:var(--p-cta-hover-bg)]">Next: {sections[idx + 1]!.title} →</button>
          ) : track ? (
            <Link href="/portal/training" className="rounded border-2 border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] px-4 py-2 text-sm font-bold text-[color:var(--p-cta-text)] no-underline hover:bg-[color:var(--p-cta-hover-bg)]">
              {completed ? "Back to My training" : "Finish"}
            </Link>
          ) : <span />}
        </div>
      </article>
    </div>
  );
}
