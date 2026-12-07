"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import RichText from "@/components/training/RichText";
import { shortDate, type RichNode } from "@/lib/training";
import { decideClaim } from "../actions";

export interface QueueItem {
  id: string; learner: string; learnerId: string; module: string; moduleSlug: string; task: string;
  instructions: RichNode | null; note: string | null; evidenceUrl: string | null; claimedAt: string;
}

const card = "portal-surface rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-4";
const field = "w-full rounded border border-[color:var(--p-border)] bg-[color:var(--p-input-bg)] px-2 py-1.5 text-sm text-[color:var(--p-text)]";
const cta = "rounded border-2 border-[#2f6b3a] bg-[#2f6b3a] px-3 py-1.5 text-sm font-bold text-white hover:opacity-90 disabled:opacity-50";
const ghost = "rounded border border-[color:var(--p-border-strong)] px-3 py-1.5 text-sm text-[color:var(--p-text)] hover:bg-[color:var(--p-hint-bg)] disabled:opacity-50";

export default function SignoffList({ items }: { items: QueueItem[] }) {
  const router = useRouter();
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [backOpen, setBackOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<Record<string, string>>({});
  const [zoom, setZoom] = useState<string | null>(null);
  const live = items.filter((i) => !gone.has(i.id));

  const decide = async (id: string, approve: boolean) => {
    setBusy(id);
    const r = await decideClaim(id, approve, notes[id] ?? "");
    setBusy(null);
    if (r.error) { setErr((e) => ({ ...e, [id]: r.error! })); return false; }
    setGone((g) => new Set(g).add(id));
    setPicked((p) => { const n = new Set(p); n.delete(id); return n; });
    return true;
  };
  const bulk = async () => {
    setBusy("bulk");
    for (const id of Array.from(picked)) await decide(id, true);
    setBusy(null);
    router.refresh();
  };

  if (!live.length) return <p className="text-sm text-[color:var(--p-text-muted)]">All caught up. 🎉</p>;
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2 text-sm text-[color:var(--p-text-muted)]">
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={picked.size === live.length} onChange={(e) => setPicked(e.target.checked ? new Set(live.map((i) => i.id)) : new Set())} />
          Select all
        </label>
        <button type="button" className={cta} disabled={!picked.size || !!busy} onClick={bulk}>
          {busy === "bulk" ? "Signing off…" : `Sign off ${picked.size || ""} selected`}
        </button>
      </div>
      {live.map((i) => (
        <article key={i.id} className={card}>
          <div className="flex flex-wrap items-start gap-3">
            <input type="checkbox" className="mt-1.5" checked={picked.has(i.id)} aria-label={`Select ${i.learner}`}
              onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(i.id); else n.delete(i.id); return n; })} />
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-[color:var(--p-text)]">
                <Link href={`/portal/training/progress/${i.learnerId}`} className="hover:underline">{i.learner}</Link> · {i.task}
              </div>
              <div className="text-xs text-[color:var(--p-text-muted)]">
                <Link href={`/portal/training/m/${i.moduleSlug}`} className="underline">{i.module}</Link> · asked {shortDate(i.claimedAt)}
              </div>
              {i.note && <p className="mt-2 rounded bg-[color:var(--p-hint-bg)] px-2 py-1 text-sm text-[color:var(--p-text)]">“{i.note}”</p>}
              {i.instructions && (
                <details className="mt-2 text-sm">
                  <summary className="cursor-pointer text-[color:var(--p-accent)]">What they had to do</summary>
                  <RichText doc={i.instructions} />
                </details>
              )}
            </div>
            {i.evidenceUrl && (
              <button type="button" onClick={() => setZoom(i.evidenceUrl)} className="shrink-0" aria-label="Open photo">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={i.evidenceUrl} alt={`Photo from ${i.learner}`} className="h-24 w-32 rounded border border-[color:var(--p-border)] object-cover" />
              </button>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[color:var(--p-border)] pt-3">
            <button type="button" className={cta} disabled={!!busy} onClick={async () => { if (await decide(i.id, true)) router.refresh(); }}>
              {busy === i.id ? "Saving…" : "Sign off ✓"}
            </button>
            <button type="button" className={ghost} disabled={!!busy} onClick={() => setBackOpen(backOpen === i.id ? null : i.id)}>Send back…</button>
            <input className={`${field} min-w-[200px] flex-1`} placeholder={backOpen === i.id ? "What should they fix? (required)" : "Note for them (optional)"}
              value={notes[i.id] ?? ""} onChange={(e) => setNotes((n) => ({ ...n, [i.id]: e.target.value }))} maxLength={500} aria-label="Note" />
            {backOpen === i.id && (
              <button type="button" className={ghost} disabled={!!busy || !(notes[i.id] ?? "").trim()} onClick={async () => { if (await decide(i.id, false)) router.refresh(); }}>
                Send back
              </button>
            )}
          </div>
          {err[i.id] && <p className="mt-2 text-sm text-[color:var(--p-error-text)]">{err[i.id]}</p>}
        </article>
      ))}
      {zoom && (
        <button type="button" className="fixed inset-0 z-50 grid place-items-center bg-black/80 p-4" onClick={() => setZoom(null)} aria-label="Close photo">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={zoom} alt="" className="max-h-full max-w-full rounded" />
        </button>
      )}
    </div>
  );
}
