"use client";
// A task as a row: a table line where there's room, two stacked lines where there isn't.
import Link from "next/link";
import { createContext, useContext, useState, type CSSProperties, type DragEvent, type ReactNode } from "react";
import { LINKS, NOTES, parseQuick, repeatText, subState, taskHref, todayCT, tsk, waitsFor, type Board, type Card, type ColKind, type ColumnDef } from "@/lib/tasks";
import { readCache, writeCache } from "@/lib/tasks-client";
import { blockerText, inputCls, panelClick, redText, short, SubBar, toast } from "./bits";
import { LinkButton } from "./Deps";
import { ColumnsMenu, ExtraField } from "./extras";
import { DueField, PriorityField, SizeField, StatusField, Tick, WhoField } from "./fields";
import { useTasks } from "./shell";
import { MoreButton } from "./sheets";

export interface ColInfo { key: string; label: string; width: number; def?: ColumnDef }
const BUILT_IN: ColInfo[] = [
  { key: "status", label: "Status", width: 116 }, { key: "who", label: "Assignee", width: 80 }, { key: "due", label: "Due", width: 84 }, { key: "priority", label: "Priority", width: 72 }, { key: "size", label: "Task size", width: 74 },
];
const WIDTH: Record<ColKind, number> = { text: 130, number: 84, date: 92, check: 84, choice: 116, links: 124 };
const colsOf = (b: Board): ColInfo[] => [...BUILT_IN, ...[NOTES, LINKS, ...b.columns].map((d) => ({ key: d.id, label: d.name, width: d.id === "notes" ? 150 : WIDTH[d.kind], def: d }))];

interface Cols { all: ColInfo[]; cols: ColInfo[]; hidden: string[]; setOrder: (keys: string[]) => void; setHidden: (keys: string[]) => void }
const ColsContext = createContext<Cols>({ all: BUILT_IN, cols: BUILT_IN, hidden: [], setOrder: () => {}, setHidden: () => {} });
export const useCols = () => useContext(ColsContext);
/** The board's columns, in the order and with the ones hidden that this person picked. Kept on this device. */
export function ColsProvider({ b, children }: { b: Board; children: ReactNode }) {
  const { uid } = useTasks();
  const [order, putOrder] = useState<string[]>(() => readCache(uid, "cols") ?? []);
  const [hidden, putHidden] = useState<string[]>(() => readCache(uid, "cols-off") ?? []);
  const at = (c: ColInfo) => { const i = order.indexOf(c.key); return i < 0 ? 999 : i; };
  const all = colsOf(b).map((c, i) => ({ c, i })).sort((x, y) => at(x.c) - at(y.c) || x.i - y.i).map((x) => x.c);
  const cols = all.filter((c) => !hidden.includes(c.key));
  // Columns of other boards keep their place too.
  const setOrder = (keys: string[]) => { const n = [...keys, ...order.filter((k) => !keys.includes(k))]; putOrder(n); writeCache(uid, "cols", n); };
  const setHidden = (keys: string[]) => { putHidden(keys); writeCache(uid, "cols-off", keys); };
  // The rows' grid reads these, so a new order only has to be said here.
  const vars = { "--cols": `minmax(220px,1fr) ${cols.map((c) => `${c.width}px`).join(" ")} 32px`, "--row": `${290 + cols.reduce((n, c) => n + c.width + 8, 40)}px` } as CSSProperties;
  return <ColsContext.Provider value={{ all, cols, hidden, setOrder, setHidden }}><div style={vars}>{children}</div></ColsContext.Provider>;
}

/** Goes on every row and on the header line above them. Needs an @container around it, inside a ColsProvider. */
const GRID = "@2xl:grid @2xl:grid-cols-(--cols) @2xl:min-w-(--row) @2xl:items-center @2xl:gap-x-2";
/** Keeps the task's name in view when there are more columns than fit. The shadow covers the row's indent. */
const STAY = "@2xl:sticky @2xl:z-[11] @2xl:bg-[color:var(--p-surface)] @2xl:shadow-[-60px_0_0_var(--p-surface)]";

export function TaskRow({ c, depth, selected, open, under, onToggle, onOpen, onMore, onAdd }: {
  /** Every subtask below it, when the page has them. */
  under?: Card[]; c: Card; depth: number; selected?: boolean; open?: boolean; onToggle?: () => void; onOpen: () => void; onMore?: () => void; onAdd?: () => void;
}) {
  const { uid, boot, status, person, board } = useTasks();
  const b = board(c.board);
  const links = !!b && !b.archived && !c.closed_at && (b.manages || c.runs || c.who.includes(uid) || c.created_by === uid);
  const { cols } = useCols();
  const done = !!c.closed_at;
  const total = under?.length ?? c.subs, finished = under ? under.filter((x) => x.closed_at).length : c.subs_done;
  const cell = "flex items-center";
  const cells: Record<string, ReactNode> = {
    status: <span key="status" className={`${cell} max-md:group-data-[off~=status]/tx:hidden`}><StatusField c={c} auto={under && subState(c, under, boot.statuses, todayCT())} /></span>,
    who: <span key="who" className={`${cell} @max-2xl:order-last max-md:group-data-[off~=who]/tx:hidden`}><WhoField c={c} size="var(--face,24px)" /></span>,
    due: <span key="due" className={`${cell} max-md:group-data-[off~=due]/tx:hidden`}><DueField c={c} blank /></span>,
    priority: <span key="priority" className={`${cell} text-[length:var(--td,12.5px)] ${c.priority === "normal" ? "@max-2xl:hidden" : "max-md:group-data-[off~=rest]/tx:hidden"}`}><PriorityField c={c} blank /></span>,
    size: <span key="size" className={`${cell} text-[length:var(--td,12.5px)] ${c.size ? "max-md:group-data-[off~=rest]/tx:hidden" : "@max-2xl:hidden"}`}><SizeField c={c} blank /></span>,
  };
  return (
    <div data-task={c.id} data-n={c.n} data-title={c.title} className={`group/r relative border-b border-[color:var(--t-row-line)] py-[var(--rp,0.5rem)] pr-2 text-[length:var(--tt,13.5px)] @2xl:py-1 ${GRID} ${selected ? "bg-[color:var(--p-hint-bg)]" : ""}`} style={{ paddingLeft: `calc(10px + ${depth} * var(--ind, 24px))` }}>
      {/* A click anywhere on the row opens it. The name is the link for the keyboard and screen readers. */}
      <Link href={taskHref(c.n)} aria-hidden tabIndex={-1} draggable={false} onClick={panelClick(onOpen)} className="absolute inset-0" />
      <div className={`flex min-w-0 items-center gap-2 max-md:gap-1.5 ${selected ? "" : STAY}`} style={{ left: `calc(10px + ${depth} * var(--ind, 24px))` }}>
        {onToggle
          ? <button type="button" onClick={onToggle} aria-expanded={open} aria-label={`${open ? "Hide" : "Show"} subtasks of ${c.title}`} className="relative z-10 -my-1.5 grid h-9 w-5 shrink-0 place-items-center text-[color:var(--p-accent)] md:h-7"><span aria-hidden className={`text-lg leading-none transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`}>›</span></button>
          : <span className="w-5 shrink-0" />}
        <Tick c={c} />
        <span className={`min-w-0 flex-1 py-[var(--tp,0.25rem)] ${done ? "opacity-55" : ""}`}>
          <span className="max-md:flex max-md:items-baseline">
          <Link href={taskHref(c.n)} draggable={false} onClick={panelClick(onOpen)}
            title={c.title} className={`min-w-0 break-words text-[color:var(--p-text)]! no-underline max-md:group-data-[fit=one]/tx:truncate after:absolute after:inset-0 after:content-[''] ${depth ? "font-medium" : "font-semibold"} ${done ? "line-through!" : ""}`}>{c.title}</Link>
          {c.repeat && <span title={`Repeats: ${repeatText(c.repeat).toLowerCase()}`} aria-label={`Repeats ${repeatText(c.repeat).toLowerCase()}`} role="img" className="ml-1.5 text-xs text-[color:var(--t-muted)]">↻</span>}
          {total > 0 && <span className="ml-2 @max-2xl:hidden"><SubBar done={finished} total={total} /></span>}
          {onAdd && <button type="button" onClick={onAdd} title="Add a subtask" aria-label={`Add a subtask to ${c.title}`} className="relative z-10 ml-1.5 shrink-0 @max-2xl:hidden max-md:group-data-bare/tx:inline-block whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11.5px] font-semibold text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)] focus-visible:opacity-100 group-hover/r:opacity-100 [@media(hover:hover)]:opacity-0">+ subtask</button>}
          {links && <LinkButton c={c} />}
          </span>
          {c.help && <span className="whitespace-nowrap text-[length:var(--td,11.5px)] font-semibold text-[color:var(--t-soon)] md:ml-1.5">✋ {c.help.taker ? `${short(person(c.help.taker)?.name)} is helping` : "Needs help"}</span>}
          {status(c.status)?.kind === "blocked" && c.blockers.map((b) => <span key={b.id} className={`block text-[length:var(--td,11.5px)] font-semibold max-md:group-data-[fit=one]/tx:truncate ${redText}`}>⛓{"\uFE0E"} {blockerText(b)}</span>)}
          {!done && status(c.status)?.kind !== "blocked" && waitsFor(c).map((b) => <span key={b.id} className="block text-[length:var(--td,11.5px)] font-medium max-md:group-data-[fit=one]/tx:truncate text-[color:var(--t-muted)]">⏳ Waits for {b.n ? `${tsk(b.n)} ` : ""}{b.label}</span>)}
        </span>
        {onMore && <span className="relative z-10 @2xl:hidden"><MoreButton c={c} onClick={onMore} /></span>}
      </div>
      <div className={`flex flex-wrap items-center gap-x-[var(--dg,0.75rem)] gap-y-0.5 pl-[52px] max-md:group-data-bare/tx:hidden @2xl:contents ${done ? "[&>*]:opacity-55" : ""}`}>
        {cols.map((k) => k.def
          ? <span key={k.key} className={`flex min-w-0 items-center text-[length:var(--td,12.5px)] ${c.extra[k.key] == null ? "@max-2xl:hidden" : "@max-2xl:max-w-full max-md:group-data-[off~=rest]/tx:hidden"}`}><ExtraField c={c} col={k.def} label={k.key !== "notes" && k.key !== "links"} /></span>
          : cells[k.key])}
        {/* On the task's own line these would push its name onto a second one. */}
        {total > 0 && <span className="order-last max-md:group-data-[off~=progress]/tx:hidden @2xl:hidden"><SubBar done={finished} total={total} tight /></span>}
        {/* One with subtasks has "+ Add a subtask" at the end of them. */}
        {onAdd && !onToggle && <button type="button" onClick={onAdd} aria-label={`Add a subtask to ${c.title}`} className="relative z-10 order-last ml-auto min-h-[var(--hit,1.5rem)] whitespace-nowrap rounded-md px-1.5 text-[length:var(--td,11.5px)] font-semibold text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)] @2xl:hidden">+ subtask</button>}
      </div>
      {onMore && <span className="relative z-10 hidden justify-self-end @2xl:block"><MoreButton c={c} onClick={onMore} /></span>}
    </div>
  );
}

/** Type a task, press Enter, type the next one. A thin line until it's clicked or has text in it.
 *  It waits a moment before shrinking back, so a click on something below it still lands there. */
export function AddRow({ board: bid, group, parent, depth = 0, autoFocus, onClose }: { board: string; group?: string | null; parent?: Card; depth?: number; autoFocus?: boolean; onClose?: () => void }) {
  const { uid, boot, board, run } = useTasks();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const b = board(bid);
  const add = async () => {
    const q = parseQuick(text, boot.people, boot.me, todayCT());
    if (!q.title || busy) return;
    setBusy(true);
    const r = await run<{ n: number; idea: boolean }>("tsk_create", { p: { board: bid, group: group ?? "", parent: parent?.id ?? "", title: q.title, who: q.who, labels: q.labels, due: q.due ?? "", priority: q.priority ?? "normal" } });
    setBusy(false);
    if (!r) return;
    setText("");
    if (r.idea) toast({ text: `Suggested ${tsk(r.n)}. Someone who runs ${b?.name} will look at it.` });
  };
  const what = parent ? "Add a subtask" : b?.manages || b?.groups.some((g) => g.id === group && g.leads?.includes(uid)) ? "Add a task" : "Suggest a task";
  return (
    <form onSubmit={(e) => { e.preventDefault(); add(); }} className="border-b border-[color:var(--t-row-line)] pr-2.5 @2xl:min-w-(--row)" style={{ paddingLeft: `calc(40px + ${depth} * var(--ind, 24px))` }}>
      <input autoFocus={autoFocus} style={{ left: `calc(40px + ${depth} * var(--ind, 24px))` }} value={text} onChange={(e) => setText(e.target.value)} readOnly={busy} maxLength={300} aria-label={parent ? `${what} to ${parent.title}` : what}
        title="@leo assigns, #machining labels, !fri or !high sets it" placeholder={`+ ${what}`} enterKeyHint="done"
        onKeyDown={(e) => { if (e.key === "Escape" && onClose) { e.stopPropagation(); onClose(); } }} onBlur={() => { if (!text.trim()) onClose?.(); }}
        className={`${inputCls} block !h-[19px] !min-h-0 !rounded-md !border-transparent !bg-transparent !px-2 !py-0 text-[12.5px] leading-5 ![transition:height_180ms_ease-out_200ms] motion-reduce:!duration-0 focus:!h-[42px] focus:text-[13.5px] focus:!delay-0 not-placeholder-shown:!h-[42px] hover:!border-[color:var(--t-dash)] focus:!border-[color:var(--t-dash)] max-md:text-base max-md:placeholder:text-[length:var(--td,0.8rem)] @2xl:sticky @2xl:max-w-xl`} />
    </form>
  );
}

/** The line of column names. Click one to sort, drag one to put it somewhere else. */
export function RowsHead({ b, by, onSort }: { b: Board; by: { col: string; desc: boolean } | null; onSort: (c: string) => void }) {
  const { all, cols, setOrder } = useCols();
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<{ col: string; after: boolean } | null>(null);
  const keys = cols.map((c) => c.key);
  /** Next to another column on screen; hidden ones stay where they are in between. */
  const put = (c: string, by1: string, after: boolean) => { const rest = all.map((x) => x.key).filter((x) => x !== c); rest.splice(rest.indexOf(by1) + (after ? 1 : 0), 0, c); setOrder(rest); };
  const step = (c: string, d: 1 | -1) => { const to = keys[keys.indexOf(c) + d]; if (to) put(c, to, d > 0); };
  const arrow = (c: string) => (by?.col === c ? (by.desc ? " ↓" : " ↑") : "");
  const end = () => { setDrag(null); setOver(null); };
  const onOver = (e: DragEvent, c: string) => {
    if (!drag) return;
    e.preventDefault(); e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect(), after = e.clientX > r.left + r.width / 2;
    if (over?.col !== c || over.after !== after) setOver({ col: c, after });
  };
  const onDrop = (e: DragEvent) => {
    if (!drag || !over) return;
    e.preventDefault(); e.stopPropagation();
    if (drag !== over.col) put(drag, over.col, over.after);
    end();
  };
  const btn = "text-left uppercase tracking-[0.05em]";
  return (
    <div className={`hidden border-b border-[color:var(--t-line)] py-1.5 pl-10 pr-2 text-[11px] font-bold uppercase tracking-[0.05em] text-[color:var(--t-muted)] ${GRID}`}>
      <button type="button" aria-label="Sort by task" onClick={() => onSort("task")} className={`${btn} self-stretch @2xl:left-10 ${STAY}`}>Task{arrow("task")}</button>
      {cols.map(({ key: c, label }) => (
        // Not a <button>: Firefox won't drag those.
        <span key={c} role="button" tabIndex={0} draggable aria-label={`${label}: sort. Alt and an arrow key move the column`} title="Click to sort, drag to move this column" onClick={() => onSort(c)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSort(c); }
            if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { e.preventDefault(); step(c, e.key === "ArrowLeft" ? -1 : 1); }
          }}
          onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", label); setDrag(c); }} onDragEnd={end} onDragOver={(e) => onOver(e, c)} onDrop={onDrop}
          className={`${btn} relative -mx-1 cursor-grab rounded px-1 py-1 hover:bg-[color:var(--p-hint-bg)] ${drag === c ? "opacity-40" : ""}`}>
          {drag && drag !== c && over?.col === c && <span aria-hidden className={`absolute inset-y-0 w-[3px] rounded bg-[color:var(--p-accent)] ${over.after ? "-right-1.5" : "-left-1.5"}`} />}
          <span className="block truncate">{label}{arrow(c)}</span>
        </span>
      ))}
      <ColumnsMenu b={b} plus />
    </div>
  );
}
