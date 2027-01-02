"use client";
// Boards as one long list, for going through them in a meeting: sub-team boards, then projects, each opening to its tasks.
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { boardHref, groupState, todayCT, type Board, type GroupState } from "@/lib/tasks";
import { readCache, writeCache } from "@/lib/tasks-client";
import { useBoardData } from "./board-data";
import { box, btnSmall, Loading, redText, tint } from "./bits";
import { PatchContext } from "./fields";
import { FoldButtons } from "./FoldButtons";
import { GroupList } from "./Groups";
import { LinkedBoards } from "./Project";
import { ErrorBox, useTasks } from "./shell";
import { useCardSheets } from "./sheets";
import { StatsButton } from "./StatsButton";
import { TextSizeButton } from "./TextSizeButton";

type Panel = { n: number | null; open: (n: number) => void };
const flip = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
const Arrow = ({ on }: { on: boolean }) => <span aria-hidden className={`grid w-5 shrink-0 place-items-center text-xl leading-none transition-transform motion-reduce:transition-none ${on ? "rotate-90" : ""}`}>›</span>;

/** Sub-teams, Other boards, Projects: between the page title (30px) and the board names (20px) in size. */
export const boardsTitle = "font-display text-2xl font-bold leading-tight !text-[color:var(--t-title)]";

export function BoardList({ sections, panel }: { sections: { key: string; name: string; boards: Board[]; /** A button beside the title. */ action?: ReactNode }[]; panel: Panel }) {
  const { uid } = useTasks();
  // What's closed is remembered on this device, so a new board starts open.
  const [shut, put] = useState<string[]>(() => readCache(uid, "list-shut") ?? []);
  const setShut = (v: string[]) => { put(v); writeCache(uid, "list-shut", v); };
  const [off, putOff] = useState<string[]>(() => readCache(uid, "list-off") ?? []);
  const setOff = (v: string[]) => { putOff(v); writeCache(uid, "list-off", v); };
  const shown = sections.filter((s) => !off.includes(s.key));
  const ids = shown.flatMap((s) => s.boards.map((b) => b.id));
  // A project also shows tasks from the boards it links.
  const trees = Array.from(new Set(shown.flatMap((s) => s.boards.flatMap((b) => [b.id, ...(b.links ?? []).map((l) => l.board)]))));
  const openAll = () => setShut(shut.filter((x) => !ids.includes(x) && !shown.some((s) => s.key === x)));
  const anyOpen = ids.some((id) => !shut.includes(id));
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span className="text-[color:var(--t-muted)]">Show:</span>
        {sections.map((s) => <label key={s.key} className="flex min-h-9 items-center gap-2 font-semibold"><input type="checkbox" checked={!off.includes(s.key)} onChange={() => setOff(flip(off, s.key))} className="size-4 accent-[#15803d]" />{s.name}</label>)}
        {ids.length > 0 && <button type="button" onClick={() => setShut(anyOpen ? Array.from(new Set([...shut, ...ids])) : shut.filter((x) => !ids.includes(x)))} className={btnSmall}>{anyOpen ? "Close all boards" : "Open all boards"}</button>}
        {ids.length > 0 && <FoldButtons boards={trees} onExpand={openAll} />}
        <span className="flex gap-1.5 md:hidden"><TextSizeButton /><StatsButton /></span>
      </div>
      {!shown.length && <p className={`${box} p-4 text-sm text-[color:var(--t-muted)]`}>Tick what to show above.</p>}
      {shown.map((s) => {
        const on = !shut.includes(s.key);
        return (
          <section key={s.key} aria-label={s.name} className="mb-7">
            <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1"><h2 className={`!m-0 ${boardsTitle}`}>
              <button type="button" aria-expanded={on} onClick={() => setShut(flip(shut, s.key))} className="flex min-h-9 items-center gap-1 text-left"><Arrow on={on} />{s.name}<span className="ml-1.5 font-body text-base font-bold text-[color:var(--t-muted)]">{s.boards.length}</span></button></h2>{s.action}</div>
            {on && <div className="grid grid-cols-1 gap-3">{s.boards.map((b) => <BoardItem key={b.id} b={b} on={!shut.includes(b.id)} toggle={() => setShut(flip(shut, b.id))} panel={panel} />)}</div>}
            {on && !s.boards.length && <p className={`${box} p-4 text-sm text-[color:var(--t-muted)]`}>None yet.</p>}
          </section>
        );
      })}
    </>
  );
}

type ItemProps = { b: Board; on: boolean; toggle: () => void; panel: Panel };
const BoardItem = (p: ItemProps) => <section aria-label={p.b.name} className="min-w-0">{p.on ? <OpenBoard {...p} /> : <Head {...p} st={null} />}</section>;

function Head({ b, on, toggle, st }: Omit<ItemProps, "panel"> & { st: GroupState | null }) {
  const n = b.sum ?? b;
  const pct = st ? (st.total ? st.pct : null) : b.sum?.total ? Math.floor((b.sum.done / b.sum.total) * 100) : null;
  return (
    <header className={`${box} flex flex-wrap items-center gap-x-4 gap-y-1 border-l-[5px] px-3 py-2`} style={{ borderLeftColor: b.color }}>
      <h3 className="!m-0 min-w-0 font-display text-xl font-bold leading-tight text-[color:var(--t-title)]"><button type="button" aria-expanded={on} onClick={toggle} className="flex min-h-9 items-center gap-1 text-left"><Arrow on={on} /><span className="min-w-0 break-words">{b.name}{b.staff_only && <span title="Mentors and Leads only"> 🔒</span>}</span></button></h3>
      <span className="flex flex-wrap gap-x-3 text-[13px] text-[color:var(--t-muted)]">
        <span>{n.open} open</span>
        {n.help > 0 && <b className="text-[color:var(--t-soon)]">{n.help} need{n.help === 1 ? "s" : ""} help</b>}
        {n.blocked > 0 && <b className={redText}>{n.blocked} blocked</b>}
        {n.late > 0 && <b className={redText}>{n.late} late</b>}
      </span>
      <span className="flex-1" />
      {pct !== null && <span className="flex items-center gap-2" title={st ? `${st.done} of ${st.total} done. ${st.why}.` : undefined}>
        <span role="progressbar" aria-label={`${b.name} progress`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-2.5 w-28 overflow-hidden rounded-full bg-[color:var(--t-col)] [[data-portal-theme=heritage]_&]:bg-[#e6d7b5]"><span className="block h-full rounded-full" style={{ width: `${pct}%`, background: pct === 100 ? "#15803d" : b.color }} /></span>
        <b className="font-mono text-xs">{pct}%</b>{st && <span className="tsk-tint whitespace-nowrap rounded-[10px] px-2.5 py-1 text-[11.5px] font-bold" style={tint(st.color)}>{st.label}</span>}</span>}
      <Link href={boardHref(b.slug)} aria-label={`Open ${b.name} on its own page`} className="text-[13px] font-semibold">Open →</Link>
    </header>
  );
}

function OpenBoard({ b, on, toggle, panel }: ItemProps) {
  const { boot } = useTasks();
  const { data, error, far, patch, move, place } = useBoardData(b.slug);
  const sheets = useCardSheets(move, place);
  const count = (o: Record<string, number> | undefined) => Object.values(o ?? {}).reduce((n, x) => n + x, 0);
  const list = { filtered: false, selected: panel.n, open: panel.open, onMore: sheets.open, onPlace: place };
  return (
    <PatchContext.Provider value={patch}>
      <Head b={b} on={on} toggle={toggle} st={data && groupState([...data.cards, ...far], count(data.older) + count(data.linked_older), boot.statuses, todayCT())} />
      <div className="pt-3 md:pl-5">
        {error && <ErrorBox>{error}</ErrorBox>}
        {!data ? !error && <Loading /> : (
          <>
            {far.length > 0 && <LinkedBoards b={b} linked={far} shown={far} older={data.linked_older ?? {}} {...list} />}
            {(!far.length || data.cards.length > 0) && <GroupList b={b} cards={data.cards} shown={data.cards} older={data.older} {...list} />}
          </>
        )}
      </div>
      {sheets.sheets}
    </PatchContext.Provider>
  );
}
