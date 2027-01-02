"use client";
import Link from "next/link";
import { useState } from "react";
import { boardHref, type Board } from "@/lib/tasks";
import { readCache, writeCache } from "@/lib/tasks-client";
import { BoardList, boardsTitle } from "./BoardList";
import { BoardSheet } from "./BoardSheet";
import { DeleteBoards } from "./DeleteBoards";
import { box, btnGhost, redText, solidBtn } from "./bits";
import { usePanel } from "./panel";
import { AddFab, Seg, TaskPage, useTasks } from "./shell";

/** How a project is going, linked groups included, and who's on it. */
function ProjectLine({ b }: { b: Board }) {
  const { board } = useTasks();
  if (!b.sum) return null;
  const pct = b.sum.total ? Math.floor((b.sum.done / b.sum.total) * 100) : 0;
  const from = Array.from(new Set((b.links ?? []).map((l) => board(l.board)?.name).filter(Boolean)));
  return (
    <>
      {b.sum.total > 0 && <span className="mt-2 flex items-center gap-2"><span role="progressbar" aria-label={`${b.name} progress`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-2 flex-1 overflow-hidden rounded-full bg-[color:var(--t-col)] [[data-portal-theme=heritage]_&]:bg-[#e6d7b5]"><span className="block h-full rounded-full" style={{ width: `${pct}%`, background: pct === 100 ? "#15803d" : b.color }} /></span><b className="font-mono text-xs">{pct}%</b></span>}
      {from.length > 0 && <span className="mt-1.5 block text-xs text-[color:var(--t-muted)]">With {from.join(", ")}</span>}
    </>
  );
}

export default function Boards() {
  const { uid, boot, can } = useTasks();
  const panel = usePanel();
  const [look, pickLook] = useState<"grid" | "list">(() => readCache(uid, "boards-look") ?? "grid");
  const setLook = (v: "grid" | "list") => { pickLook(v); writeCache(uid, "boards-look", v); };
  const [view, setView] = useState<"now" | "archived">("now");
  const [deleting, setDeleting] = useState(false);
  const [making, setMaking] = useState<"board" | "project" | null>(null);
  const list = boot.boards.filter((b) => b.archived === (view === "archived"));
  const own = (b: Board) => (b.subteam && boot.subteams?.includes(b.subteam) ? 0 : 1);
  // Yours first, then the other sub-teams from Crew Roster, then the ones added here (kind "sub").
  const subteams = list.filter((b) => b.kind === "subteam" || b.kind === "sub").sort((a, b) => own(a) - own(b) || Number(a.kind === "sub") - Number(b.kind === "sub"));
  const others = list.filter((b) => b.kind === "board");
  const groups: [string, Board[]][] = view === "archived"
    ? Array.from(new Set(list.map((b) => b.season))).map((s) => [s, list.filter((b) => b.season === s)])
    : [["Sub-teams", subteams], ["Other boards", others], ["Projects", list.filter((b) => b.kind === "project")]];
  // Each sits beside the title of the section its board goes in.
  const add = (kind: "board" | "project") => can("boards") && view === "now" && <button type="button" onClick={() => setMaking(kind)} className={solidBtn}>{kind === "board" ? "+ New sub-team" : "+ New project"}</button>;
  return (
    <TaskPage title="Boards" sub={`${boot.season} season. Each sub-team has a board; projects can have their own.`} aside={look === "list" ? panel.aside : undefined} actions={
      <div className="flex flex-wrap items-center gap-2">
        <Seg label="Which boards" active={view} onPick={(k) => setView(k as "now")} items={[{ key: "now", label: "This season" }, { key: "archived", label: "Archived" }]} />
        <Seg label="Layout" active={look} onPick={(k) => setLook(k as "grid")} items={[{ key: "grid", label: "Grid" }, { key: "list", label: "List" }]} />
        {boot.lead && boot.boards.length > 0 && <button type="button" onClick={() => setDeleting(true)} className={btnGhost}>Delete boards…</button>}
      </div>}>
      {look === "list" && <BoardList panel={panel} sections={[{ key: "subteam", name: "Sub-teams", boards: subteams, action: add("board") }, ...(others.length ? [{ key: "board", name: "Other boards", boards: others }] : []), { key: "project", name: "Projects", boards: list.filter((b) => b.kind === "project"), action: add("project") }]} />}
      {look === "grid" && groups.map(([g, bs]) => (bs.length > 0 || (view === "now" && g !== "Other boards")) && (
        <section key={g} className="mb-6">
          <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1"><h2 className={`!m-0 ${boardsTitle}`}>{g}</h2>{g === "Sub-teams" ? add("board") : g === "Projects" && add("project")}</div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {bs.map((b) => { const n = b.sum ?? b; return (
              <Link key={b.id} href={boardHref(b.slug)} className={`${box} block border-l-4 p-4 text-[color:var(--p-text)]! no-underline hover:border-[color:var(--p-border-strong)]`} style={{ borderLeftColor: b.color }}>
                <span className="block font-display text-xl font-bold text-[color:var(--t-title)]">{b.name}{b.staff_only && <span title="Mentors and Leads only"> 🔒</span>}</span>
                <span className="mt-1 flex flex-wrap gap-x-3 text-[13px] text-[color:var(--t-muted)]">
                  <span>{n.open} open</span>
                  {n.help > 0 && <b className="text-[color:var(--t-soon)]">{n.help} need{n.help === 1 ? "s" : ""} help</b>}
                  {n.blocked > 0 && <b className={redText}>{n.blocked} blocked</b>}
                  {n.late > 0 && <b className={redText}>{n.late} late</b>}
                </span>
                <ProjectLine b={b} />
              </Link>
            ); })}
          </div>
          {!bs.length && <p className={`${box} p-4 text-sm text-[color:var(--t-muted)]`}>{g === "Sub-teams" ? "No sub-team boards yet." : <>No projects yet{can("boards") ? ". Make one for work that crosses sub-teams, like an intake, or that belongs to none, like an award essay." : "."}</>}</p>}
        </section>
      ))}
      {view === "archived" && !list.length && <p className={`${box} p-4 text-sm text-[color:var(--t-muted)]`}>No archived boards.</p>}
      {deleting && <DeleteBoards onClose={() => setDeleting(false)} />}
      {making && <BoardSheet kind={making} onClose={() => setMaking(null)} />}
      <AddFab />
    </TaskPage>
  );
}
