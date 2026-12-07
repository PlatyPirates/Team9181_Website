"use client";
import { useState } from "react";
import Link from "next/link";
import { areaLabel, type TrackItem, type TrackRow } from "@/lib/training";
import { deleteTrack, saveTrack } from "../../actions";

const field = "w-full rounded border border-[color:var(--p-border)] bg-[color:var(--p-input-bg)] px-2 py-1.5 text-sm text-[color:var(--p-text)]";
const lab = "mb-1 block font-mono text-[0.62rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]";
const small = "rounded border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] px-2 py-1 text-xs text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)] disabled:opacity-40";
const card = "portal-surface mt-6 rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-4";
const cta = "rounded border-2 border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] px-4 py-2 text-sm font-bold text-[color:var(--p-cta-text)] hover:bg-[color:var(--p-cta-hover-bg)] disabled:opacity-60";

export default function TrackEditor({ track, items: items0, modules, areaOptions, readOnly, badges }: {
  track: TrackRow; items: TrackItem[]; modules: { id: string; title: string; areas: string[] }[];
  badges: { id: string; name: string; emoji: string }[];
  areaOptions: { value: string; label: string }[]; readOnly: boolean;
}) {
  const [t, setT] = useState({ title: track.title, summary: track.summary ?? "", slug: track.slug, areas: track.areas, sequential: track.sequential, status: track.status, badge_id: track.badge_id ?? null });
  const [items, setItems] = useState(items0.map((i) => ({ module_id: i.module_id, required: i.required })));
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ error?: string; ok?: boolean } | null>(null);
  const title = (id: string) => modules.find((m) => m.id === id)?.title ?? "(unpublished module)";
  const left = modules.filter((m) => !items.some((i) => i.module_id === m.id));
  const move = (i: number, d: -1 | 1) => setItems((xs) => {
    const j = i + d; if (j < 0 || j >= xs.length) return xs;
    const n = xs.slice(); [n[i], n[j]] = [n[j]!, n[i]!]; return n;
  });
  const save = async (status?: TrackRow["status"]) => {
    setBusy(true); setMsg(null);
    const r = await saveTrack(track.id, { ...t, status: status ?? t.status, items });
    setBusy(false);
    setMsg(r);
    if (!r.error && status) setT((x) => ({ ...x, status }));
  };

  return (
    <div>
      {readOnly && <p className="mt-4 text-sm text-[color:var(--p-text-muted)]">You can see this track but only publishers in its areas can change it.</p>}
      <fieldset disabled={readOnly || busy} className="contents">
        <div className={`${card} grid gap-3 sm:grid-cols-2`}>
          <label className="sm:col-span-2"><span className={lab}>Title</span>
            <input value={t.title} onChange={(e) => setT({ ...t, title: e.target.value })} maxLength={140} className={field} /></label>
          <label className="sm:col-span-2"><span className={lab}>Summary</span>
            <textarea value={t.summary} onChange={(e) => setT({ ...t, summary: e.target.value })} maxLength={600} rows={2} className={field} /></label>
          <label><span className={lab}>Link name</span>
            <input value={t.slug} onChange={(e) => setT({ ...t, slug: e.target.value.toLowerCase() })} maxLength={80} className={`${field} font-mono`} />
            <span className="text-xs text-[color:var(--p-text-faint)]">/portal/training/t/{t.slug}</span></label>
          <div><span className={lab}>Areas</span>
            <div className="flex flex-wrap gap-2 text-sm text-[color:var(--p-text)]">
              {areaOptions.map((a) => (
                <label key={a.value} className="flex items-center gap-1">
                  <input type="checkbox" checked={t.areas.includes(a.value)}
                    onChange={(e) => setT({ ...t, areas: e.target.checked ? [...t.areas, a.value] : t.areas.filter((x) => x !== a.value) })} />
                  {a.label ?? areaLabel(a.value)}
                </label>
              ))}
            </div></div>
          <label className="sm:col-span-2"><span className={lab}>Badge for finishing it (optional)</span>
            <select value={t.badge_id ?? ""} onChange={(e) => setT({ ...t, badge_id: e.target.value || null })} className={field}>
              <option value="">No badge</option>
              {badges.map((b) => <option key={b.id} value={b.id}>{b.emoji} {b.name}</option>)}
            </select>
            <span className="text-xs text-[color:var(--p-text-faint)]">Awarded when every Required module is completed, including to people who already finished.</span></label>
          <label className="flex items-center gap-2 text-sm text-[color:var(--p-text)] sm:col-span-2">
            <input type="checkbox" checked={t.sequential} onChange={(e) => setT({ ...t, sequential: e.target.checked })} />
            Step by step: each module opens once the required modules before it are completed
          </label>
        </div>

        <div className={card}>
          <span className={lab}>Modules, in order</span>
          {items.length ? (
            <ol className="grid gap-1">
              {items.map((i, n) => (
                <li key={i.module_id} className="flex flex-wrap items-center gap-2 rounded border border-[color:var(--p-border)] px-2 py-1.5 text-sm">
                  <b className="w-6 text-[color:var(--p-text-muted)]">{n + 1}.</b>
                  <span className="min-w-0 flex-1 text-[color:var(--p-text)]">{title(i.module_id)}</span>
                  <label className="flex items-center gap-1 text-xs text-[color:var(--p-text-muted)]">
                    <input type="checkbox" checked={i.required} onChange={(e) => setItems((xs) => xs.map((x) => (x.module_id === i.module_id ? { ...x, required: e.target.checked } : x)))} /> Required
                  </label>
                  <button type="button" className={small} onClick={() => move(n, -1)} aria-label="Move up">↑</button>
                  <button type="button" className={small} onClick={() => move(n, 1)} aria-label="Move down">↓</button>
                  <button type="button" className={small} onClick={() => setItems((xs) => xs.filter((x) => x.module_id !== i.module_id))}>Remove</button>
                </li>
              ))}
            </ol>
          ) : <p className="text-sm text-[color:var(--p-text-faint)]">No modules yet.</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <select value={pick} onChange={(e) => setPick(e.target.value)} className="rounded border border-[color:var(--p-border)] bg-[color:var(--p-input-bg)] px-2 py-1.5 text-sm text-[color:var(--p-text)] min-w-[240px]" aria-label="Module to add">
              <option value="">Add a published module…</option>
              {left.map((m) => <option key={m.id} value={m.id}>{m.title} ({m.areas.map(areaLabel).join(", ")})</option>)}
            </select>
            <button type="button" className={small} disabled={!pick} onClick={() => { setItems((xs) => [...xs, { module_id: pick, required: true }]); setPick(""); }}>Add</button>
          </div>
        </div>
      </fieldset>

      {!readOnly && (
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button type="button" className={cta} disabled={busy} onClick={() => save()}>{busy ? "Saving…" : "Save"}</button>
          {t.status !== "published"
            ? <button type="button" className={small} disabled={busy} onClick={() => save("published")}>Save and publish</button>
            : <button type="button" className={small} disabled={busy} onClick={() => save("draft")}>Unpublish</button>}
          {t.status === "published" && <Link href={`/portal/training/t/${t.slug}`} className="text-sm text-[color:var(--p-accent)] underline">View as learner</Link>}
          <span className="flex-1" />
          <button type="button" className={small} disabled={busy} onClick={() => { if (confirm("Delete this track? Assignments of it are removed too.")) void deleteTrack(track.id); }}>Delete track</button>
        </div>
      )}
      {msg?.error && <p className="mt-2 text-sm text-[color:var(--p-error-text)]" role="alert">{msg.error}</p>}
      {msg?.ok && <p className="mt-2 text-sm text-[color:var(--p-text-muted)]" role="status">Saved. Status: {t.status}.</p>}
    </div>
  );
}
