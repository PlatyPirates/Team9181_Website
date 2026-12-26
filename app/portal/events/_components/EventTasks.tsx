"use client";
// What needs doing for this event. These are real tasks, so they also show on their board and in My tasks.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { taskHref } from "@/lib/tasks";
import { change, errMsg, rpc } from "@/lib/tasks-client";
import { btnGhost, btnSmall, muted, panel, sectionTitle } from "./ui";

interface Item { id: string; n: number; title: string; done: boolean; review: boolean; due: string | null; opens: boolean; who: string[]; mine: boolean; ticks: boolean; free: boolean }
interface Data { manages: boolean; boards: { id: string; name: string }[]; tasks: Item[] }

export function EventTasks({ eventId, me, closed }: { eventId: string; me: string; /** The event is over or cancelled: nothing new is added. */ closed: boolean }) {
  const [data, setData] = useState<Data | null>(null);
  const [text, setText] = useState("");
  const [board, setBoard] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => rpc<Data | null>("tsk_event", { p_event: eventId }).then(setData).catch(() => {}), [eventId]);
  useEffect(() => { load(); }, [load]);
  if (!data || (!data.tasks.length && (!data.manages || closed))) return null;
  const run = async (fn: string, args: Record<string, unknown>) => {
    setBusy(true); setErr(null);
    try { await change(fn, args); return true; } catch (e) { setErr(errMsg(e)); return false; } finally { await load(); setBusy(false); }
  };
  const done = data.tasks.filter((t) => t.done).length;
  return (
    <section aria-label="Checklist">
      <h2 className={sectionTitle}>Checklist{data.tasks.length > 0 && <span className={`text-sm font-normal ${muted}`}> {done} of {data.tasks.length} done</span>}</h2>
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
          {!data.tasks.length && <li className={`py-2 ${muted}`}>Add what to bring or get ready. Anyone in Tasks can pick one up.</li>}
        </ul>
        {data.manages && !closed && data.boards.length > 0 && (
          <form className="mt-3 flex flex-wrap gap-2" onSubmit={async (e) => { e.preventDefault(); if (text.trim() && (await run("tsk_event_add", { p_event: eventId, p_title: text, p_board: board || data.boards[0]!.id }))) setText(""); }}>
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={160} placeholder="Bring the banner" aria-label="Add to the checklist" className="min-h-10 min-w-0 flex-1 basis-48 rounded-lg border border-[color:var(--p-border-strong)] bg-[color:var(--p-input-bg)] px-3 text-sm" />
            <select value={board || data.boards[0]!.id} onChange={(e) => setBoard(e.target.value)} aria-label="Board it goes on" title="Board it goes on" className="min-h-10 min-w-0 max-w-full rounded-lg border border-[color:var(--p-border-strong)] bg-[color:var(--p-input-bg)] px-2 text-sm">{data.boards.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
            <button disabled={busy || !text.trim()} className={btnGhost}>Add</button>
          </form>
        )}
        {err && <p role="alert" className="mt-2 text-sm text-[color:var(--p-error-text)]">{err}</p>}
      </div>
    </section>
  );
}
