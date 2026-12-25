"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { taskHref, tsk, waitsFor, type Card } from "@/lib/tasks";
import { BoardChip, blockerText, HelpNote, LabelChip, panelClick, redText, SubBar, tint } from "./bits";
import { DueField, PriorityField, SizeField, StatusField, WhoField } from "./fields";
import { useTasks } from "./shell";

/** One task. The whole card opens it, except its fields, which change in place. `actions` sits above the link. */
export function TaskCard({ c, showBoard, showStatus, showGroup, actions, onOpen, dragging, selected, children }: {
  c: Card; showBoard?: boolean; showStatus?: boolean; showGroup?: boolean; actions?: ReactNode; onOpen?: () => void; dragging?: boolean; selected?: boolean; children?: ReactNode;
}) {
  const { board, status } = useTasks();
  const s = status(c.status);
  const blocked = s?.kind === "blocked";
  const edge = c.help ? "border-[#b45309] shadow-[inset_3px_0_0_#b45309]" : blocked ? "border-[#dc2626] shadow-[inset_3px_0_0_#dc2626]" : "border-[color:var(--t-line)]";
  return (
    <article data-task={c.id} data-n={c.n} data-title={c.title} className={`portal-surface relative rounded-[10px] border bg-[color:var(--p-surface)] px-[11px] py-[var(--cp,0.625rem)] ${edge} ${dragging ? "opacity-40" : ""} ${selected ? "outline-2 outline-[color:var(--p-accent)]" : ""}`}>
      <div className="flex items-center gap-2">
        <span className="shrink-0 font-mono text-[11px] text-[color:var(--t-muted)]">{tsk(c.n)}</span>
        {showBoard && <BoardChip b={board(c.board)} />}
        {showGroup && c.gname && <span className="tsk-ink min-w-0 truncate text-[11px] font-semibold" style={tint(c.gname.color)} title={c.gname.name}>{c.gname.name}</span>}
        <span className="flex-1" />
        {actions && <span className="relative z-10">{actions}</span>}
        <span className="flex max-md:group-data-[off~=rest]/tx:hidden"><PriorityField c={c} /></span>
      </div>
      <h3 className="mb-[7px] mt-[3px] break-words font-body text-[length:var(--tt,13.5px)] font-semibold leading-[1.3] max-md:mb-1">
        {/* The link covers the card, so all of it can be tapped. */}
        <Link href={taskHref(c.n)} draggable={false} onClick={panelClick(onOpen)} className="text-[color:var(--p-text)]! no-underline after:absolute after:inset-0 after:content-['']">{c.title}</Link>
        {c.up && <span className="block text-[11.5px] font-normal text-[color:var(--t-muted)]">↳ part of {c.up.title}</span>}
      </h3>
      <HelpNote c={c} />
      {blocked && c.blockers.map((b) => <p key={b.id} className={`-mt-0.5 mb-[7px] text-[11.5px] font-semibold ${redText}`}>⛓{"\uFE0E"} {blockerText(b)}</p>)}
      {!blocked && !c.closed_at && waitsFor(c).map((b) => <p key={b.id} className="-mt-0.5 mb-[7px] text-[11.5px] text-[color:var(--t-muted)]">⏳ Waits for {b.n ? `${tsk(b.n)} ` : ""}{b.label}</p>)}
      {(c.steps > 0 || c.subs > 0) && (
        <p className="-mt-0.5 mb-[7px] text-[11px] text-[color:var(--p-accent)] max-md:group-data-[off~=progress]/tx:hidden">{c.subs > 0 && <span className="mr-2 whitespace-nowrap"><SubBar done={c.subs_done} total={c.subs} /> of {c.subs} subtask{c.subs === 1 ? "" : "s"}</span>}{c.steps > 0 && `☑ ${c.done} of ${c.steps}`}</p>
      )}
      {children}
      <div className="flex flex-wrap items-center gap-1.5">
        {showStatus && <span className="flex max-md:group-data-[off~=status]/tx:hidden"><StatusField c={c} /></span>}
        {c.labels.map((l) => <span key={l.id} className="flex min-w-0 max-md:group-data-[off~=rest]/tx:hidden"><LabelChip l={l} /></span>)}
        <span className="flex-1" />
        <span className="flex max-md:group-data-[off~=due]/tx:hidden"><DueField c={c} /></span>
        <span className="flex max-md:group-data-[off~=rest]/tx:hidden"><SizeField c={c} /></span>
        <span className="flex max-md:group-data-[off~=who]/tx:hidden"><WhoField c={c} size="var(--face,22px)" /></span>
      </div>
    </article>
  );
}
