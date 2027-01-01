"use client";
// Tasks linked to this event from the Tasks app. Things to bring or get ready go on a checklist (EventChecklists).
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { taskHref } from "@/lib/tasks";
import { change, errMsg, rpc } from "@/lib/tasks-client";
import { btnSmall, muted, panel, sectionTitle } from "./ui";

interface Item { id: string; n: number; title: string; done: boolean; review: boolean; due: string | null; opens: boolean; who: string[]; mine: boolean; ticks: boolean; free: boolean }
interface Data { tasks: Item[] }

export function EventTasks({ eventId, me }: { eventId: string; me: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => rpc<Data | null>("tsk_event", { p_event: eventId }).then(setData).catch(() => {}), [eventId]);
  useEffect(() => { load(); }, [load]);
  if (!data?.tasks.length) return null;
  const run = async (fn: string, args: Record<string, unknown>) => {
    setBusy(true); setErr(null);
    try { await change(fn, args); } catch (e) { setErr(errMsg(e)); } finally { await load(); setBusy(false); }
  };
  const done = data.tasks.filter((t) => t.done).length;
  return (
    <section aria-label="Tasks">
      <h2 className={sectionTitle}>Tasks<span className={`text-sm font-normal ${muted}`}> {done} of {data.tasks.length} done</span></h2>
      <div className={`${panel} mt-3`}>
        <ul className="divide-y divide-[color:var(--p-border)] text-sm">
          {data.tasks.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <input type="checkbox" checked={t.done} disabled={!t.ticks || busy} onChange={() => run("tsk_event_tick", { p_task: t.id, p_on: !t.done })} aria-label={`Done: ${t.title}`} className="size-5 shrink-0 accent-[#15803d]" />
              <span className={`min-w-0 flex-1 basis-40 break-words ${t.done ? `line-through ${muted}` : "font-semibold"}`}>{t.opens ? <Link href={taskHref(t.n)} className="text-inherit!">{t.title}</Link> : t.title}
                {t.review && <span className={`font-normal ${muted}`}> · being checked</span>}</span>
              <span className={muted}>{t.who.join(", ") || (t.done ? "" : "Nobody yet")}</span>
              {t.free && !t.done && <button type="button" disabled={busy} onClick={() => run("tsk_assign", { p_task: t.id, p_member: me, p_on: true })} aria-label={`I'll do it: ${t.title}`} className={btnSmall}>I&apos;ll do it</button>}
            </li>
          ))}
        </ul>
        {err && <p role="alert" className="mt-2 text-sm text-[color:var(--p-error-text)]">{err}</p>}
      </div>
    </section>
  );
}
