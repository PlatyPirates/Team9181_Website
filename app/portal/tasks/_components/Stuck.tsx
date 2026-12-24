"use client";
import Link from "next/link";
import { useState } from "react";
import { taskHref, tsk, waited, type Card } from "@/lib/tasks";
import { rpc, useList } from "@/lib/tasks-client";
import { blockerText, BoardChip, box, Face, lbl, Loading, panelClick, redText, short, solidBtn } from "./bits";
import { TaskCard } from "./TaskCard";
import { usePanel } from "./panel";
import { AddFab, ErrorBox, Seg, TaskPage, useTasks } from "./shell";
import { MoreButton, useCardSheets } from "./sheets";

const th = "border-b border-[color:var(--t-line)] px-3.5 py-2.5 text-left text-[11px] font-bold uppercase tracking-[0.05em] text-[color:var(--t-muted)]";
const td = "border-b border-[color:var(--t-row-line)] px-3.5 py-3";
const since = (c: Card) => c.blockers.map((b) => b.at).sort()[0] ?? c.status_at;

export default function Stuck() {
  const { uid, version, boot, board, status, person } = useTasks();
  const { data, error } = useList<Card[] | null>(uid, "stuck", () => rpc("tsk_stuck"), version);
  const [at, setAt] = useState("all");
  const panel = usePanel();
  const sheets = useCardSheets();
  const all = data ?? [];
  const boards = boot.boards.filter((b) => all.some((c) => c.board === b.id));
  const list = all.filter((c) => at === "all" || !boards.some((b) => b.id === at) || c.board === at);
  const help = list.filter((c) => c.help).sort((a, b) => a.help!.at.localeCompare(b.help!.at));
  const blocked = list.filter((c) => status(c.status)?.kind === "blocked").sort((a, b) => since(a).localeCompare(since(b)));
  const age = (c: Card) => <span className={`text-[11px] font-semibold ${/^([5-9]|\d{2,}) days$/.test(waited(since(c))) ? redText : ""}`}>{waited(since(c))}</span>;
  return (
    <TaskPage title="Blocked" sub="Everything waiting on something, oldest first. For the weekly leads meeting." aside={panel.aside}
      actions={boards.length > 1 && <Seg label="Board" active={boards.some((b) => b.id === at) ? at : "all"} onPick={setAt} items={[{ key: "all", label: "All boards" }, ...boards.map((b) => ({ key: b.id, label: b.name }))]} />}>
      {error && <ErrorBox>{error}</ErrorBox>}
      {!data && !error && <Loading />}
      {help.length > 0 && (
        <section className="mb-6">
          <h2 className={`mb-1.5 font-body ${lbl}`}>Needs help · {help.length}</h2>
          <div className="grid gap-2 lg:grid-cols-2">{help.map((c) => <TaskCard key={c.id} c={c} showBoard onOpen={() => panel.open(c.n)}><HelpButtons c={c} /></TaskCard>)}</div>
        </section>
      )}
      {data && help.length > 0 && <h2 className={`mb-1.5 font-body ${lbl}`}>Blocked · {blocked.length}</h2>}
      {data && !blocked.length && <p className={`${box} p-5 text-sm text-[color:var(--t-muted)]`}>Nothing is blocked{at === "all" ? "" : " on this board"}.</p>}
      {blocked.length > 0 && (
        <>
          <div className={`${box} hidden overflow-x-auto md:block`}>
            <table className="w-full border-collapse text-[13px]">
              <thead><tr>{["Task", "Board", "Waiting on", "Assignee", "Blocked for"].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
              <tbody>{blocked.map((c) => (
                <tr key={c.id}>
                  <td className={td}><span className="font-mono text-[11.5px] text-[color:var(--t-muted)]">{tsk(c.n)}</span> <Link href={taskHref(c.n)} onClick={panelClick(() => panel.open(c.n))} className="font-bold text-[color:var(--p-text)]! no-underline hover:underline">{c.title}</Link></td>
                  <td className={td}><BoardChip b={board(c.board)} colored /></td>
                  <td className={`${td} ${redText}`}>{c.blockers.map((b) => <span key={b.id} className="block">⛓{"\uFE0E"} {b.kind === "purchase" ? `🛒 ${b.label}` : b.kind === "task" ? `${b.n ? `${tsk(b.n)} ` : ""}${b.label}` : blockerText(b)}</span>)}{!c.blockers.length && "No reason given"}</td>
                  <td className={td}><span className="flex flex-wrap gap-x-3 gap-y-1">{c.who.map((id) => <span key={id} className="flex items-center gap-1.5 whitespace-nowrap"><Face id={id} size={22} />{short(person(id)?.name)}</span>)}{!c.who.length && <span className="text-[color:var(--t-muted)]">Nobody yet</span>}</span></td>
                  <td className={`${td} whitespace-nowrap`}>{age(c)}</td>
                </tr>))}</tbody>
            </table>
          </div>
          <div className="grid gap-2 md:hidden">{blocked.map((c) => <TaskCard key={c.id} c={c} showBoard actions={<MoreButton c={c} onClick={() => sheets.open(c)} />}><p className="mb-1.5 text-[11.5px]">Blocked for {age(c)}</p></TaskCard>)}</div>
        </>
      )}
      <AddFab />
      {sheets.sheets}
    </TaskPage>
  );
}

/** "I'm on it" for people who can help; "Sorted" for them and whoever asked. */
export function HelpButtons({ c }: { c: Card }) {
  const { boot, board, uid, run } = useTasks();
  if (!c.help) return null;
  const mine = c.who.includes(uid) || c.help.by === uid;
  const canHelp = (board(c.board)?.manages || c.lead || boot.staff) && c.help.by !== uid;
  if (!mine && !canHelp) return null;
  return (
    <div className="relative z-10 my-2 flex gap-2">
      {canHelp && !c.help.taker && <button type="button" onClick={() => run("tsk_help_take", { p_task: c.id }, "They've been told you're coming.")} className={solidBtn}>I&apos;m on it</button>}
      <button type="button" onClick={() => run("tsk_help_done", { p_task: c.id }, "Marked as sorted.")} className="rounded-xl border border-[color:var(--t-band-line)] px-3.5 py-[9px] text-[13px] font-bold text-[color:var(--p-accent)]">Sorted</button>
    </div>
  );
}
