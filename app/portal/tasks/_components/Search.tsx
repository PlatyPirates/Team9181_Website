"use client";
import { useEffect, useState } from "react";
import type { Card } from "@/lib/tasks";
import { errMsg, rpc } from "@/lib/tasks-client";
import { box, inputCls, lbl } from "./bits";
import { TaskCard } from "./TaskCard";
import { usePanel } from "./panel";
import { ErrorBox, TaskPage, useTasks } from "./shell";

export default function Search() {
  const { version } = useTasks();
  const [q, setQ] = useState("");
  const [res, setRes] = useState<{ q: string; cards: Card[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const panel = usePanel();
  useEffect(() => {
    if (!q.trim()) return;
    let live = true;
    const t = setTimeout(() => rpc<Card[]>("tsk_search", { p_q: q }).then((r) => { if (live) { setRes({ q, cards: r ?? [] }); setErr(null); } }).catch((e) => live && setErr(errMsg(e))), 250);
    return () => { live = false; clearTimeout(t); };
  }, [q, version]);
  const cards = q.trim() ? res?.cards ?? [] : [];
  const open = cards.filter((c) => !c.closed_at), done = cards.filter((c) => c.closed_at);
  return (
    <TaskPage title="Search" aside={panel.aside}>
      <input type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Title, description, label or number (152)" aria-label="Search tasks" className={`${inputCls} max-w-xl text-base`} />
      {err && <div className="mt-4"><ErrorBox>{err}</ErrorBox></div>}
      {([["Open", open], ["Finished", done]] as const).map(([h, list]) => list.length > 0 && (
        <section key={h}><h2 className={`mb-1.5 mt-5 font-body ${lbl}`}>{h} · {list.length}</h2><div className="grid gap-2 md:grid-cols-2">{list.map((c) => <TaskCard key={c.id} c={c} showBoard showStatus onOpen={() => panel.open(c.n)} />)}</div></section>
      ))}
      {q.trim() && res?.q === q && !cards.length && <p className={`${box} mt-4 p-4 text-sm text-[color:var(--t-muted)]`}>No tasks match “{q}”.</p>}
    </TaskPage>
  );
}
