"use client";
import { useEffect, useState } from "react";
import { linkEventModule } from "@/app/portal/training/actions";
import { labelCls } from "./styles";

type Linked = { id: string; title: string; slug: string; status: string };
const STATUS: Record<string, string> = { completed: "✓ done", ready: "waiting for sign-off", in_progress: "started", not_started: "not started" };

/** "Do before this event" training modules in the event panel. */
export default function EventTraining({ eventId }: { eventId: string }) {
  const [data, setData] = useState<{ linked: Linked[]; canLink: boolean; options: { id: string; title: string }[] } | null>(null);
  const [pick, setPick] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [v, setV] = useState(0);
  useEffect(() => {
    let alive = true;
    fetch(`/api/training/event?event=${eventId}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => alive && j && setData(j))
      .catch(() => {});
    return () => { alive = false; };
  }, [eventId, v]);
  if (!data || (!data.linked.length && !data.canLink)) return null;
  const change = async (id: string, on: boolean) => {
    setErr(null);
    const r = await linkEventModule(eventId, id, on);
    if (r.error) setErr(r.error);
    setPick("");
    setV((n) => n + 1);
  };
  return (
    <div>
      <dt className={labelCls}>Training to do first</dt>
      <dd className="mt-1 grid gap-1 text-sm">
        {data.linked.map((m) => (
          <div key={m.id} className="flex flex-wrap items-center gap-2">
            <a href={`/portal/training/m/${m.slug}`} className="font-semibold text-[color:var(--p-accent)] underline">{m.title}</a>
            <span className="text-xs text-[color:var(--p-text-muted)]">{STATUS[m.status] ?? m.status}</span>
            {data.canLink && <button type="button" className="text-xs text-[color:var(--p-text-muted)] underline" onClick={() => void change(m.id, false)}>Unlink</button>}
          </div>
        ))}
        {data.canLink && (
          <div className="flex flex-wrap gap-2">
            <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Module to link"
              className="rounded border border-[color:var(--p-border)] bg-[color:var(--p-input-bg)] px-2 py-1 text-xs text-[color:var(--p-text)]">
              <option value="">Link a training module…</option>
              {data.options.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
            </select>
            <button type="button" disabled={!pick} onClick={() => void change(pick, true)}
              className="rounded border border-[color:var(--p-border-strong)] px-2 py-1 text-xs text-[color:var(--p-accent)] disabled:opacity-40">Link</button>
          </div>
        )}
        {err && <span className="text-xs text-[color:var(--p-error-text)]">{err}</span>}
      </dd>
    </div>
  );
}
