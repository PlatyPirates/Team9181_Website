"use client";
// Which task has to finish before another can start: the two lists on a task's page, picking tasks to link, and dragging an arrow from one task to another.
import Link from "next/link";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type PointerEvent as RPointer, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { kindOf, shortDay, taskHref, tsk, type Card, type Dep, type TaskDetail } from "@/lib/tasks";
import { change, errMsg, rpc } from "@/lib/tasks-client";
import { useBoardChoices } from "./AddSheet";
import { bigBtn, BoardChip, btnCta, btnGhost, chipBtn, ErrorLine, inputCls, lbl, muted, panelClick, Sheet, short, StatusChip, toast } from "./bits";
import { root } from "./fields";
import { useTasks } from "./shell";

/** after: this task waits for others. before: others wait for this one. */
type Way = "after" | "before";
type Mini = Pick<Card, "id" | "n" | "title">;
const TITLE: Record<Way, string> = { after: "Waits for", before: "Holding up" };
const HINT: Record<Way, string> = { after: "Have to finish before this can start", before: "Can't start until this is done" };

interface Linking { open: (c: Card, way?: Way) => void; /** Press on the button: held and dragged it draws an arrow. */ press: (e: RPointer, c: Card) => void; /** Whether the click that just came was the end of a drag. */ dragged: () => boolean }
const Ctx = createContext<Linking | null>(null);
export const useLinking = () => useContext(Ctx)!;

interface Arrow { /** Where it starts, on the page rather than the screen, so scrolling keeps it there. */ px: number; py: number; x: number; y: number; to: Mini | null; box: DOMRect | null }

export function LinkProvider({ children }: { children: ReactNode }) {
  const [sheet, setSheet] = useState<{ c: Card; way?: Way } | null>(null);
  const [ask, setAsk] = useState<{ a: Card; b: Mini } | null>(null);
  const [arrow, setArrow] = useState<Arrow | null>(null);
  const moved = useRef(false);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const value = useMemo<Linking>(() => ({
    open: (c, way) => setSheet({ c, way }),
    dragged: () => moved.current,
    press: (e, c) => {
      if (e.button || !e.isPrimary) return;
      stop.current?.();
      moved.current = false;
      const px = e.clientX + window.scrollX, py = e.clientY + window.scrollY;
      let x = e.clientX, y = e.clientY, to: Mini | null = null, frame = 0;
      const look = () => {
        const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-task]");
        to = el && el.dataset.task !== c.id ? { id: el.dataset.task!, n: Number(el.dataset.n), title: el.dataset.title! } : null;
        setArrow({ px, py, x, y, to, box: to ? el!.getBoundingClientRect() : null });
      };
      // Near the top or bottom edge the page scrolls along, to reach tasks that are off the screen.
      const roll = () => {
        const by = y < 70 ? -14 : y > window.innerHeight - 70 ? 14 : 0;
        if (by) { window.scrollBy(0, by); look(); }
        frame = requestAnimationFrame(roll);
      };
      const move = (ev: PointerEvent) => {
        x = ev.clientX; y = ev.clientY;
        if (!moved.current) {
          if (Math.hypot(x - e.clientX, y - e.clientY) < 6) return;
          moved.current = true;
          frame = requestAnimationFrame(roll);
        }
        look();
      };
      const end = () => {
        cancelAnimationFrame(frame);
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", end);
        window.removeEventListener("keydown", key, true);
        stop.current = null;
        setArrow(null);
      };
      const up = () => { const b = moved.current ? to : null; end(); if (b) setAsk({ a: c, b }); };
      const key = (ev: KeyboardEvent) => { if (ev.key === "Escape") { ev.stopImmediatePropagation(); end(); } };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", end);
      window.addEventListener("keydown", key, true);
      stop.current = end;
    },
  }), []);

  return (
    <Ctx.Provider value={value}>
      {children}
      {arrow && createPortal(<ArrowLine a={arrow} />, root())}
      {sheet && <DepSheet c={sheet.c} way={sheet.way} onClose={() => setSheet(null)} />}
      {ask && <WhichFirst a={ask.a} b={ask.b} onClose={() => setAsk(null)} />}
    </Ctx.Provider>
  );
}

function ArrowLine({ a }: { a: Arrow }) {
  const x0 = a.px - window.scrollX, y0 = a.py - window.scrollY;
  const dx = a.x - x0, dy = a.y - y0, d = Math.hypot(dx, dy) || 1;
  // A gentle bow, flatter the more upright it is, so it never flips sides as the pointer moves.
  const bow = (0.2 * dx) / d;
  const cx = x0 + dx / 2 + dy * bow, cy = y0 + dy / 2 - dx * bow;
  // The head points the way the line arrives, and the line stops inside the head.
  const away = Math.hypot(a.x - cx, a.y - cy) || 1, ux = (a.x - cx) / away, uy = (a.y - cy) / away;
  const head = Math.min(16, d / 2), at = (back: number, side: number) => `${a.x - ux * back - uy * side} ${a.y - uy * back + ux * side}`;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[60]">
      {a.box && <div className="absolute rounded-md outline-3 outline-dashed outline-[color:var(--p-accent)]" style={{ left: a.box.left, top: a.box.top, width: a.box.width, height: a.box.height }} />}
      <svg className="absolute inset-0 size-full text-[color:var(--p-accent)]">
        <circle cx={x0} cy={y0} r="5" fill="currentColor" />
        <path d={`M${x0} ${y0} Q${cx} ${cy} ${at(head * 0.7, 0)}`} fill="none" stroke="currentColor" strokeWidth="3" />
        <path data-head d={`M${a.x} ${a.y} L${at(head, head * 0.45)} L${at(head, -head * 0.45)}Z`} fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
      <span className="absolute max-w-60 truncate rounded-lg bg-[color:var(--p-cta-bg)] px-2.5 py-1 text-xs font-bold text-[color:var(--p-cta-text)] shadow-lg" style={{ left: Math.min(a.x + 14, window.innerWidth - 250), top: a.y + 18 }}>{a.to ? `Link with ${tsk(a.to.n)}` : "Drop it on a task"}</span>
    </div>
  );
}

/** On a task's line, when you point at it: click to pick tasks, or hold and drag to another task. */
export function LinkButton({ c }: { c: Card }) {
  const link = useLinking();
  return (
    <button type="button" onPointerDown={(e) => link.press(e, c)} onMouseDown={(e) => e.preventDefault()} onClick={() => { if (!link.dragged()) link.open(c); }}
      title="Dependencies: click to pick a task, or hold and drag to one" aria-label={`Add a dependency to ${c.title}`}
      className="relative z-10 ml-0.5 hidden cursor-grab touch-none whitespace-nowrap rounded-md px-1.5 text-base leading-5 font-semibold text-[color:var(--p-accent)] opacity-0 hover:bg-[color:var(--p-hint-bg)] focus-visible:opacity-100 active:cursor-grabbing group-hover/r:opacity-100 [@media(hover:hover)]:inline-block"><span aria-hidden>⇢</span></button>
  );
}

const Name = ({ t }: { t: Mini }) => <span className="min-w-0 break-words"><span className="font-mono text-xs">{tsk(t.n)}</span> <b>{t.title}</b></span>;

/** After dropping the arrow. */
function WhichFirst({ a, b, onClose }: { a: Card; b: Mini; onClose: () => void }) {
  const { refresh } = useTasks();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async (way: Way) => {
    setBusy(true); setErr(null);
    try {
      await change("tsk_depend", { p_task: a.id, p_way: way, p_others: [b.id] });
      toast({ text: way === "after" ? `${tsk(a.n)} waits for ${tsk(b.n)}.` : `${tsk(b.n)} waits for ${tsk(a.n)}.` });
      refresh(); onClose();
    } catch (e) { setErr(errMsg(e)); setBusy(false); }
  };
  const option = (way: Way, first: Mini, then: Mini) => (
    <button type="button" disabled={busy} onClick={() => go(way)} className="grid gap-1 rounded-xl border-2 border-[color:var(--p-border)] p-3 text-left text-sm hover:border-[color:var(--p-cta-bg)] hover:bg-[color:var(--p-hint-bg)] disabled:opacity-60">
      <span className="flex gap-2"><span aria-hidden>1.</span><Name t={first} /></span>
      <span className="flex gap-2"><span aria-hidden>2.</span><Name t={then} /></span>
      <span className={`text-xs ${muted}`}>{tsk(then.n)} can&apos;t start until {tsk(first.n)} is done</span>
    </button>
  );
  return (
    <Sheet title="Which one goes first?" onClose={onClose}>
      <div className="grid gap-2.5">{option("before", a, b)}{option("after", b, a)}<ErrorLine>{err}</ErrorLine></div>
    </Sheet>
  );
}

/** Pick one or more tasks from any board, or make one that isn't there yet. */
function DepSheet({ c, way: first, onClose }: { c: Card; way?: Way; onClose: () => void }) {
  const { boot, uid, board, status, refresh, can } = useTasks();
  const boards = useBoardChoices();
  const [way, setWay] = useState<Way>(first ?? "after");
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ q: string; list: Card[] } | null>(null);
  const [picked, setPicked] = useState<Mini[]>([]);
  const [making, setMaking] = useState(false);
  const [bid, setBid] = useState(c.board);
  const [gid, setGid] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!q.trim()) return;
    let live = true;
    const t = setTimeout(() => rpc<Card[]>("tsk_search", { p_q: q }).then((r) => live && setFound({ q, list: (r ?? []).filter((x) => !x.closed_at && x.id !== c.id).slice(0, 12) })).catch((e) => live && setErr(errMsg(e))), 250);
    return () => { live = false; clearTimeout(t); };
  }, [q, c.id]);
  const flip = (t: Mini) => setPicked((l) => (l.some((x) => x.id === t.id) ? l.filter((x) => x.id !== t.id) : [...l, { id: t.id, n: t.n, title: t.title }]));
  const linked = (t: Card) => way === "after" ? c.blockers.some((x) => x.kind === "task" && x.n === t.n) : t.blockers.some((x) => x.kind === "task" && x.n === c.n);
  const b = board(bid);
  const mine = !!b && (b.manages || b.groups.some((g) => g.id === gid && g.leads?.includes(uid)));
  const mayMake = boards.filter((x) => x.manages || can("propose") || x.groups.some((g) => g.leads?.includes(uid)));

  const save = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await change<{ n: number | null; idea: boolean | null }>("tsk_depend", { p_task: c.id, p_way: way, p_others: picked.map((x) => x.id), p_new: making ? { board: bid, group: gid, title: q.trim() } : null });
      toast({ text: making && r.n ? (r.idea ? `Asked ${b?.name} for ${tsk(r.n)}, and linked it.` : `Added ${tsk(r.n)} and linked it.`) : `Linked ${picked.length === 1 ? tsk(picked[0]!.n) : `${picked.length} tasks`}.` });
      refresh(); onClose();
    } catch (e) { setErr(errMsg(e)); setBusy(false); }
  };
  const total = picked.length + (making ? 1 : 0);
  const ready = total > 0 && (!making || !!q.trim());
  return (
    <Sheet title="Add a dependency" onClose={onClose}>
      <p className={`-mt-2 mb-3 text-sm ${muted}`}>{tsk(c.n)} · {c.title}</p>
      <div className="grid gap-3 text-sm">
        <div role="group" aria-label="Which way" className="grid grid-cols-2 gap-2">
          {(["after", "before"] as const).map((k) => (
            <button key={k} type="button" aria-pressed={way === k} onClick={() => setWay(k)} className={`rounded-xl border-2 p-2.5 text-left ${way === k ? "border-[color:var(--p-cta-bg)] bg-[color:var(--p-hint-bg)]" : "border-[color:var(--p-border)]"}`}>
              <b className="block">{k === "after" ? "This waits for…" : "This goes before…"}</b><span className={`text-xs ${muted}`}>{HINT[k]}</span></button>
          ))}
        </div>
        {picked.length > 0 && <div className="flex flex-wrap gap-1.5">{picked.map((x) => <button key={x.id} type="button" onClick={() => flip(x)} aria-label={`Take off ${x.title}`} className={`${chipBtn(true)} max-w-full truncate`}>{tsk(x.n)} {x.title} ×</button>)}</div>}
        <input autoFocus value={q} maxLength={160} onChange={(e) => setQ(e.target.value)} placeholder={making ? "What needs doing?" : "Search every board by name or number"} aria-label={making ? "New task" : "Find a task"} className={inputCls} />
        {!making && q.trim() && (
          <ul className="max-h-[34vh] divide-y divide-[color:var(--p-border)] overflow-y-auto">
            {found?.list.map((x) => {
              const on = picked.some((y) => y.id === x.id), had = linked(x);
              return (
                <li key={x.id}><button type="button" aria-pressed={on} disabled={had} onClick={() => flip(x)} className={`flex min-h-11 w-full flex-wrap items-center gap-x-2 gap-y-1 px-2 py-2 text-left disabled:opacity-55 ${on ? "bg-[color:var(--p-hint-bg)]" : ""}`}>
                  <span className="font-mono text-xs">{tsk(x.n)}</span><span className="min-w-0 flex-1 basis-40 break-words font-semibold">{x.title}</span>
                  <BoardChip b={board(x.board)} colored />{had ? <span className={`text-xs ${muted}`}>Linked already</span> : <StatusChip s={status(x.status)} />}<span aria-hidden className={`font-bold ${on ? "text-[#15803d]" : "text-transparent"}`}>✓</span></button></li>
              );
            })}
            {found?.q === q && !found.list.length && <li className={`py-2 ${muted}`}>No open task like that.</li>}
          </ul>
        )}
        {!making && mayMake.length > 0 && <button type="button" onClick={() => { setMaking(true); if (!mayMake.some((x) => x.id === bid)) setBid(mayMake[0]!.id); }} className="justify-self-start font-semibold text-[color:var(--p-accent)] hover:underline">+ {q.trim() ? `Make a new task “${q.trim()}”` : "It doesn't exist yet: make a new task"}</button>}
        {making && (
          <div className="grid gap-2">
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="grid gap-1"><span className={lbl}>Board</span><select value={bid} onChange={(e) => { setBid(e.target.value); setGid(""); }} className={inputCls}>{mayMake.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
              {!!b?.groups.length && <label className="grid gap-1"><span className={lbl}>Group</span><select value={gid} onChange={(e) => setGid(e.target.value)} className={inputCls}><option value="">No group</option>{b.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>}
            </div>
            <p className={`text-xs ${muted}`}>{mine ? `It goes on ${b?.name} as ${boot.statuses.find((s) => s.kind === "ready")?.name ?? "a new task"}.` : `You don't run ${b?.name}, so this asks for it: the people who run it get it as an idea to accept.`}</p>
            <button type="button" onClick={() => setMaking(false)} className="justify-self-start text-xs font-semibold text-[color:var(--p-accent)] hover:underline">Search for one instead</button>
          </div>
        )}
        <ErrorLine>{err}</ErrorLine>
        <button type="button" disabled={!ready || busy} onClick={save} className={`${btnCta} ${bigBtn}`}>{busy ? "Saving…" : making ? (mine ? "Make it and link" : "Ask for it and link") : picked.length > 1 ? `Link ${picked.length} tasks` : "Link"}</button>
      </div>
    </Sheet>
  );
}

/** Both lists on a task's page. */
export function DepsSection({ t, adds, onOpen }: { t: TaskDetail; adds: boolean; onOpen?: (n: number) => void }) {
  const { boot, status, board, person, run } = useTasks();
  const link = useLinking();
  if (!t.after || !t.before || (!adds && !t.after.length && !t.before.length)) return null;
  const waits = t.after.filter((x) => !x.done).length;
  const idle = ["idea", "ready", "blocked"].includes(kindOf(boot.statuses, t.status));
  /** The other one is due too late for the plan to work. */
  const clash = (x: Dep, way: Way) => {
    const [a, z] = way === "after" ? [x, t] : [t, x];
    const start = z.start ?? z.due;
    return !x.done && !t.closed_at && a.due && start && a.due > start ? `${way === "after" ? "It's" : "This is"} due ${shortDay(a.due)}, after ${way === "after" ? "this one" : "it"} ${z.start ? "starts" : "is due"} (${shortDay(start)})` : null;
  };
  const list = (way: Way, items: Dep[]) => (
    <div className="min-w-0 rounded-[10px] border border-[color:var(--t-line)] p-2.5">
      <h3 className="!m-0 font-body text-[13px] font-bold">{TITLE[way]}</h3>
      <p className="mb-1.5 text-[11.5px] text-[color:var(--t-muted)]">{HINT[way]}</p>
      <ul className="grid gap-2" aria-label={TITLE[way]}>
        {items.map((x) => {
          const late = clash(x, way);
          return (
            <li key={x.id} className="flex items-start gap-1.5 text-[13px]">
              <div className={`min-w-0 flex-1 ${x.done ? "opacity-60" : ""}`}>
                {x.n ? <Link href={taskHref(x.n)} onClick={panelClick(onOpen && (() => onOpen(x.n!)))} className={`break-words font-semibold ${x.done ? "line-through!" : ""}`}><span className="font-mono text-[11px] font-normal">{tsk(x.n)}</span> {x.title}</Link> : <i>{x.title}</i>}
                <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-[color:var(--t-muted)]">
                  {x.status && <StatusChip s={status(x.status)} />}{x.board && x.board !== t.board && <span>{board(x.board)?.name}</span>}{x.who[0] && <span>{short(person(x.who[0])?.name)}</span>}{!x.done && x.due && <span>due {shortDay(x.due)}</span>}
                </span>
                {late && <span className="block text-[11.5px] font-semibold text-[color:var(--t-soon)]">⚠{"\uFE0E"} {late}</span>}
              </div>
              {adds && x.edits && <button type="button" onClick={() => run("tsk_undepend", { p_dep: x.id }, "Unlinked.")} aria-label={`Unlink ${x.title}`} title="Unlink" className="-mt-1 size-8 shrink-0 text-[color:var(--t-muted)] md:size-6">×</button>}
            </li>
          );
        })}
      </ul>
      {adds && !(way === "after" && t.closed_at) && <button type="button" onClick={() => link.open(t, way)} aria-label={`Add to ${TITLE[way]}`} className={`${btnGhost} mt-2 !px-2.5 !py-1 text-xs`}>+ Add a task</button>}
    </div>
  );
  return (
    <section className="mt-4" aria-label="Dependencies">
      <h2 className={`mb-1.5 font-body ${lbl}`}>Dependencies</h2>
      {waits > 0 && idle && <p className="mb-2 rounded-[10px] bg-[#fef3c7] px-3 py-2 text-[13px] font-semibold text-[#92400e]">⏳ This can start when {waits === 1 ? "the task" : `the ${waits} tasks`} it waits for {waits === 1 ? "is" : "are"} done.</p>}
      <div className="grid gap-2 sm:grid-cols-2">{list("after", t.after)}{list("before", t.before)}</div>
    </section>
  );
}
