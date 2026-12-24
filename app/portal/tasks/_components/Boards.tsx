"use client";
import Link from "next/link";
import { useState } from "react";
import { boardHref, type Board } from "@/lib/tasks";
import { BoardSheet } from "./BoardSheet";
import { DeleteBoards } from "./DeleteBoards";
import { box, btnGhost, lbl, redText, solidBtn } from "./bits";
import { AddFab, Seg, TaskPage, useTasks } from "./shell";

export default function Boards() {
  const { boot, can } = useTasks();
  const [view, setView] = useState<"now" | "archived">("now");
  const [deleting, setDeleting] = useState(false);
  const [making, setMaking] = useState(false);
  const list = boot.boards.filter((b) => b.archived === (view === "archived"));
  const own = (b: Board) => (b.subteam && boot.subteams?.includes(b.subteam) ? 0 : 1);
  const groups: [string, Board[]][] = view === "archived"
    ? Array.from(new Set(list.map((b) => b.season))).map((s) => [s, list.filter((b) => b.season === s)])
    : [["Sub-teams", list.filter((b) => b.kind === "subteam").sort((a, b) => own(a) - own(b))], ["Projects", list.filter((b) => b.kind === "project")]];
  return (
    <TaskPage title="Boards" sub={`${boot.season} season. Each sub-team has a board; projects can have their own.`} actions={
      <div className="flex flex-wrap items-center gap-2">
        <Seg label="Which boards" active={view} onPick={(k) => setView(k as "now")} items={[{ key: "now", label: "This season" }, { key: "archived", label: "Archived" }]} />
        {boot.lead && boot.boards.length > 0 && <button type="button" onClick={() => setDeleting(true)} className={btnGhost}>Delete boards…</button>}
        {can("boards") && <button type="button" onClick={() => setMaking(true)} className={solidBtn}>+ New board</button>}
      </div>}>
      {groups.map(([g, bs]) => (bs.length > 0 || g === "Projects") && (
        <section key={g} className="mb-6">
          <h2 className={`mb-2 font-body ${lbl}`}>{g}</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {bs.map((b) => (
              <Link key={b.id} href={boardHref(b.slug)} className={`${box} block border-l-4 p-4 text-[color:var(--p-text)]! no-underline hover:border-[color:var(--p-border-strong)]`} style={{ borderLeftColor: b.color }}>
                <span className="block font-display text-xl font-bold text-[color:var(--t-title)]">{b.name}{b.staff_only && <span title="Mentors and Leads only"> 🔒</span>}</span>
                <span className="mt-1 flex flex-wrap gap-x-3 text-[13px] text-[color:var(--t-muted)]">
                  <span>{b.open} open</span>
                  {b.help > 0 && <b className="text-[color:var(--t-soon)]">{b.help} need{b.help === 1 ? "s" : ""} help</b>}
                  {b.blocked > 0 && <b className={redText}>{b.blocked} blocked</b>}
                  {b.late > 0 && <b className={redText}>{b.late} late</b>}
                </span>
              </Link>
            ))}
          </div>
          {!bs.length && <p className={`${box} p-4 text-sm text-[color:var(--t-muted)]`}>No project boards yet{can("boards") ? ". Make one for work that crosses sub-teams, like an intake or an award essay." : "."}</p>}
        </section>
      ))}
      {view === "archived" && !list.length && <p className={`${box} p-4 text-sm text-[color:var(--t-muted)]`}>No archived boards.</p>}
      {deleting && <DeleteBoards onClose={() => setDeleting(false)} />}
      {making && <BoardSheet onClose={() => setMaking(false)} />}
      <AddFab />
    </TaskPage>
  );
}
