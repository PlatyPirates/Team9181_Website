"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { SectionBody, type UrlMap } from "@/components/training/Blocks";
import type { Section } from "@/lib/training";
import { heartbeat, viewSection } from "../../actions";

/**
 * Steps a learner through a module one section at a time. A section counts as
 * viewed once it has been open a few seconds and scrolled to the bottom; the
 * module completes when every section is viewed. Time on task is reported every
 * 30s while the tab is visible and the learner has done something in the last 2 min.
 */
export default function Player({
  moduleId, title, sections, urls, startAt, viewed: viewed0, completed: completed0, track, previewBanner,
}: {
  moduleId: string;
  title: string;
  sections: Section[];
  urls: UrlMap;
  startAt?: string | null;
  viewed?: string[];
  completed?: boolean;
  /** Record progress (false in the editor preview and for people who can't take training). */
  track: boolean;
  previewBanner?: React.ReactNode;
}) {
  const first = Math.max(0, sections.findIndex((s) => s.id === startAt));
  const [idx, setIdx] = useState(first);
  const [viewed, setViewed] = useState<Set<string>>(() => new Set(viewed0 ?? []));
  const [completed, setCompleted] = useState(!!completed0);
  const [justDone, setJustDone] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const lastActive = useRef(0);
  const section = sections[idx];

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
      void viewSection(moduleId, section.id).then((r) => {
        if (r.status === "completed") { setCompleted((was) => { if (!was) setJustDone(true); return true; }); }
      });
    };
    const t = setTimeout(() => { timeUp = true; send(); }, 3000);
    const el = endRef.current;
    const io = el ? new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { seenEnd = true; send(); } }) : null;
    if (el && io) io.observe(el);
    return () => { clearTimeout(t); io?.disconnect(); };
  }, [track, moduleId, section]);

  // Time on task.
  useEffect(() => {
    if (!track) return;
    const bump = () => { lastActive.current = Date.now(); };
    bump();
    const evs = ["pointerdown", "keydown", "scroll", "pointermove"] as const;
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const iv = setInterval(() => {
      if (document.visibilityState === "visible" && Date.now() - lastActive.current < 120_000) void heartbeat(moduleId, 30);
    }, 30_000);
    return () => { evs.forEach((e) => window.removeEventListener(e, bump)); clearInterval(iv); };
  }, [track, moduleId]);

  const go = (i: number) => {
    setIdx(i);
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  if (!section) return <p className="mt-6 text-[color:var(--p-text-muted)]">This module has no sections yet.</p>;
  const pct = Math.round((viewed.size / sections.length) * 100);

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
        </div>
      </aside>

      <article className="portal-surface min-w-0 rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-5 sm:p-8">
        {previewBanner}
        {justDone && (
          <div className="mb-4 rounded-lg border border-[#2f6b3a]/40 bg-[#2f6b3a]/10 p-3 text-sm text-[color:var(--p-text)]" role="status">
            🎉 You finished <b>{title}</b>. It now shows as completed in My training.
          </div>
        )}
        <span className="font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">Section {idx + 1} of {sections.length}</span>
        <h2 className="mt-1 font-display text-3xl font-bold text-[color:var(--p-text)]">{section.title}</h2>
        <SectionBody blocks={section.blocks} urls={urls} />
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
