"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { dueLabel, taskHref, todayCT } from "@/lib/tasks";
import { createClient } from "@/utils/supabase/client";

/** "Your tasks today", shown right after checking in. Nothing shows if there are none. */
export default function TasksToday() {
  const [list, setList] = useState<{ n: number; title: string; due: string | null; status: string }[]>([]);
  useEffect(() => {
    let live = true;
    createClient().rpc("tsk_today_list").then(({ data }) => { if (live && Array.isArray(data)) setList(data); });
    return () => { live = false; };
  }, []);
  if (!list.length) return null;
  const today = todayCT();
  return (
    <section className="portal-surface w-full rounded-xl border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] p-4 text-left text-[color:var(--p-text)]">
      <h2 className="font-display text-lg font-bold">Your tasks today</h2>
      <ul className="mt-1 divide-y divide-[color:var(--p-border)]">
        {list.map((t) => {
          const d = t.due ? dueLabel(t.due, today) : null;
          return (
            <li key={t.n}><Link href={taskHref(t.n)} className="flex min-h-11 items-center gap-3 py-2 text-sm text-[color:var(--p-text)]! no-underline">
              <span className="min-w-0 flex-1 font-semibold">{t.title}</span>
              {d && <span className={`whitespace-nowrap text-xs font-semibold ${d.tone === "late" ? "text-[#b91c1c] [[data-portal-theme=dark]_&]:text-[#fca5a5]" : "text-[color:var(--p-text-muted)]"}`}>{d.text}</span>}
            </Link></li>
          );
        })}
      </ul>
      <Link href="/portal/tasks" className="mt-1 inline-block text-sm">All my tasks →</Link>
    </section>
  );
}
