"use client";
// A task's fields, changed where they're shown: click the status, people, due date, priority or size.
// People who can't change one just see it.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { addDays, canMove, nextDow, PRIORITIES, SIZE_HINTS, SIZES, tickTo, todayCT, tsk, waitText, type Card, type GroupState, type Status } from "@/lib/tasks";
import { DueText, Faces, inputCls, PeoplePicker, PriorityChip, Sheet, SizeChip, StatusChip, tint, toast } from "./bits";
import { rpc } from "@/lib/tasks-client";
import { BlockSheet } from "./sheets";
import { useTasks } from "./shell";

/** Lets a page show a change before the database answers. */
export const PatchContext = createContext<(id: string, p: Partial<Card>) => void>(() => {});

export const root = () => document.querySelector(".portal-root") ?? document.body;
export const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

/** A small menu under its button; a bottom sheet on phones. */
export function Pop({ label, title, trigger, children, className = "", width = 224, onOpen, onClose }: {
  label: string; title: string; trigger: ReactNode; children: (close: () => void) => ReactNode; className?: string; width?: number;
  /** `onClose` runs when it's closed any way but Esc: a place to save what was typed. */
  onOpen?: () => void; onClose?: () => void;
}) {
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top?: number; bottom?: number; max: number } | "sheet" | null>(null);
  const shut = useRef(onClose);
  useEffect(() => { shut.current = onClose; }, [onClose]);
  const close = () => { setAt(null); onClose?.(); };
  const toggle = () => {
    if (at) return close();
    onOpen?.();
    if (!window.matchMedia("(min-width: 768px)").matches) return setAt("sheet");
    const r = btn.current!.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    const below = window.innerHeight - r.bottom;
    setAt(below > 300 || below > r.top ? { left, top: r.bottom + 4, max: below - 12 } : { left, bottom: window.innerHeight - r.top + 4, max: r.top - 12 });
  };
  const open = !!at && at !== "sheet";
  useEffect(() => {
    if (!open) return;
    const back = btn.current;
    menu.current?.querySelector<HTMLElement>("input,textarea,button")?.focus({ preventScroll: true });
    const away = (e: Event) => { if (!menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) { setAt(null); shut.current?.(); } };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); setAt(null); btn.current?.focus({ preventScroll: true }); }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const all = Array.from(menu.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? []);
      const i = all.indexOf(document.activeElement as HTMLElement);
      if (i < 0 && document.activeElement?.matches("input[type=date],input[type=number],textarea")) return;
      e.preventDefault();
      all[(i + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus();
    };
    document.addEventListener("pointerdown", away, true);
    // Only a scroll that moves the button away: one still settling from before the click doesn't count.
    const from = back?.getBoundingClientRect();
    const scrolled = (e: Event) => { const r = back?.getBoundingClientRect(); if (!from || !r || Math.abs(r.top - from.top) + Math.abs(r.left - from.left) > 8) away(e); };
    document.addEventListener("scroll", scrolled, true);
    document.addEventListener("keydown", key, true);
    return () => {
      // The menu had the focus: give it back to the button.
      if (!document.activeElement || document.activeElement === document.body) back?.focus({ preventScroll: true });
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("scroll", scrolled, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [open]);
  return (
    // Clicks and touches in the menu would otherwise reach the card or row it belongs to.
    <span className="relative z-10 inline-flex min-w-0 max-w-full" onClick={stop} onTouchStart={stop} onTouchEnd={stop}>
      <button ref={btn} type="button" onClick={toggle} aria-haspopup="dialog" aria-expanded={!!at} aria-label={label} title={label}
        className={`inline-flex min-h-6 items-center rounded-md hover:ring-2 hover:ring-[color:var(--t-band-line)] focus-visible:ring-2 focus-visible:ring-[color:var(--p-accent)] max-md:min-h-[var(--hit,2rem)] ${className}`}>{trigger}</button>
      {at === "sheet" && createPortal(<Sheet title={title} onClose={close}>{children(close)}</Sheet>, root())}
      {at && at !== "sheet" && createPortal(
        <div ref={menu} role="dialog" aria-label={title} style={{ left: at.left, top: at.top, bottom: at.bottom, width, maxHeight: Math.min(at.max, 420) }}
          className="portal-surface fixed z-50 overflow-y-auto rounded-xl border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] p-1.5 text-[13px] text-[color:var(--p-text)] shadow-xl">{children(close)}</div>, root())}
    </span>
  );
}

/** One choice in a Pop. */
export function Choice({ on, onClick, children, hint, danger }: { on?: boolean; onClick: () => void; children: ReactNode; hint?: string; danger?: boolean }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={`flex min-h-12 w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-[color:var(--p-hint-bg)] md:min-h-8 ${on ? "bg-[color:var(--p-hint-bg)] font-bold" : ""} ${danger ? "text-[color:var(--t-late)]" : ""}`}>
      <span className="min-w-0 flex-1">{children}{hint && <span className="block text-[11.5px] font-normal text-[color:var(--t-muted)]">{hint}</span>}</span>
      {on && <span aria-hidden className="font-bold text-[#15803d]">✓</span>}
    </button>
  );
}

function useMay(c: Card) {
  const { uid, board, status } = useTasks();
  const b = board(c.board);
  const live = !!b && !b.archived;
  const runs = live && (b.manages || c.runs);
  return { b, live, runs, edits: runs || (live && c.created_by === uid && status(c.status)?.kind === "idea") };
}

/** Takes a tick back: the task returns to the status it had before. */
export function useUntick() {
  const { run } = useTasks();
  const patch = useContext(PatchContext);
  return (c: Card, s: Status) => {
    patch(c.id, { status: s.id, closed_at: null, was: null });
    return run("tsk_untick", { p_task: c.id }, `${tsk(c.n)} is back to ${s.name}.`);
  };
}

/** Moves a card, on screen first. */
export function useMove() {
  const { run } = useTasks();
  const patch = useContext(PatchContext);
  return (c: Card, s: Status, ok = `${tsk(c.n)} moved to ${s.name}.`) => {
    patch(c.id, { status: s.id, was: s.kind === "done" || s.kind === "review" ? c.status : null, closed_at: s.kind === "done" ? c.closed_at ?? new Date().toISOString() : null });
    return run("tsk_move", { p_task: c.id, p_status: s.id }, ok);
  };
}

const none = "text-[color:var(--t-muted)]";

/** `auto`: what its subtasks add up to, shown in place of its own status. The menu still sets its own. */
export function StatusField({ c, auto }: { c: Card; auto?: GroupState | null }) {
  const { boot, status } = useTasks();
  const move = useMove();
  const [block, setBlock] = useState<string | null>(null);
  const { b, live } = useMay(c);
  const s = status(c.status);
  const to = live ? boot.statuses.filter((x) => canMove(boot, b!, c, x)) : [];
  const waiting = waitText(c);
  const chip = auto ? <span className="tsk-tint inline-flex shrink-0 items-center whitespace-nowrap rounded-[10px] px-2 py-0.5 text-[length:var(--td,11px)] font-bold" style={tint(auto.color)}>{auto.label}</span> : <StatusChip s={s} />;
  if (to.length < 2) return auto ? <span title={auto.why}>{chip}</span> : chip;
  return (
    <>
      <Pop label={auto ? `Status: ${auto.label}. ${auto.why}. Change` : `Status: ${s?.name}. Change`} title="Status" trigger={chip}>
        {(close) => <>{auto && <p className="px-2.5 pb-1.5 pt-1 text-[11.5px] text-[color:var(--t-muted)]"><b>{auto.label}</b> comes from its subtasks and dates. Its own status:</p>}{waiting && !c.closed_at && <p className="px-2.5 pb-1.5 pt-1 text-[11.5px] text-[color:var(--t-muted)]">⏳ {waiting}.</p>}{to.map((x) => (
          <Choice key={x.id} on={x.id === c.status} onClick={() => {
            close();
            if (x.id === c.status) return;
            if (x.kind === "blocked") setBlock(x.id);
            else if (x.kind === "done" && c.subs > c.subs_done) toast({ text: `${tsk(c.n)} still has open subtasks. Finish them first.`, bad: true });
            else move(c, x);
          }}><StatusChip s={x} />{x.kind === "blocked" && x.id !== c.status && " …"}</Choice>
        ))}</>}
      </Pop>
      {block && createPortal(<div onClick={stop} onTouchStart={stop}><BlockSheet c={c} status={block} onClose={() => setBlock(null)} onDone={() => toast({ text: "Marked blocked." })} /></div>, root())}
    </>
  );
}

export function WhoField({ c, size = 22 }: { c: Card; size?: number | string }) {
  const { boot, uid, can, status, run } = useTasks();
  const patch = useContext(PatchContext);
  const { b, live, runs } = useMay(c);
  const [find, setFind] = useState("");
  const [missing, setMissing] = useState<Record<string, string[]>>();
  // Who still needs the training this task asks for, looked up when the list opens.
  const look = () => { if (runs && c.needs?.length) rpc<Record<string, string[]>>("tsk_missing", { p_task: c.id }).then(setMissing).catch(() => {}); };
  const mine = c.who.includes(uid);
  const take = live && !runs && !c.who.length && status(c.status)?.kind === "ready" && can("self_assign");
  if (!runs && !take && !(live && mine && !c.closed_at)) return <Faces ids={c.who} size={size} />;
  const set = (id: string, on: boolean) => {
    patch(c.id, { who: on ? [...c.who, id] : c.who.filter((x) => x !== id) });
    run("tsk_assign", { p_task: c.id, p_member: id, p_on: on });
  };
  const face = c.who.length ? <Faces ids={c.who} size={size} />
    : <span aria-hidden className="grid place-items-center rounded-full border border-dashed border-[color:var(--t-muted)] text-xs leading-none text-[color:var(--t-muted)]" style={{ width: size, height: size }}>+</span>;
  const names = c.who.map((id) => boot.people.find((p) => p.id === id)?.name ?? "Former member").join(", ");
  const q = find.trim().toLowerCase();
  const rank = (p: (typeof boot.people)[number]) => (c.who.includes(p.id) ? 0 : p.id === uid ? 1 : b?.subteam && p.subteams?.includes(b.subteam) ? 2 : 3);
  return (
    <Pop label={`Assignee: ${names || "nobody yet"}. Change`} title="Who's on it?" trigger={face} width={runs ? 280 : 200} onOpen={look}>
      {(close) => runs ? (
        <>
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find someone" aria-label="Find someone" className={`${inputCls} mb-1 md:!py-1.5 md:text-[13px]`} />
          <PeoplePicker people={boot.people.filter((p) => p.name.toLowerCase().includes(q) && (!b?.staff_only || p.role !== "student")).sort((x, y) => rank(x) - rank(y))} picked={c.who} onToggle={(id) => set(id, !c.who.includes(id))} missing={missing} />
        </>
      ) : take ? <Choice onClick={() => { close(); set(uid, true); }}>I&apos;ll take it</Choice> : <Choice onClick={() => { close(); set(uid, false); }}>Step off this task</Choice>}
    </Pop>
  );
}

function useSave(c: Card) {
  const { run } = useTasks();
  const patch = useContext(PatchContext);
  return (p: Partial<Pick<Card, "due" | "priority" | "size">>) => { patch(c.id, p); run("tsk_update", { p_task: c.id, p: Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v ?? ""])) }); };
}

export function DueField({ c, blank }: { c: Card; blank?: boolean }) {
  const save = useSave(c);
  const { edits } = useMay(c);
  const text = <DueText due={c.due} done={!!c.closed_at} />;
  if (!edits) return c.due ? text : blank ? <span className={none}>–</span> : null;
  const today = todayCT();
  const pick: [string, string][] = [["Today", today], ["Tomorrow", addDays(today, 1)], ["Saturday", nextDow(addDays(today, 2), 6)], ["In a week", addDays(today, 7)]];
  return (
    <Pop label={c.due ? `Due ${c.due}. Change` : "Set a due date"} title="Due date" trigger={c.due ? text : <span className={`whitespace-nowrap text-[length:var(--td,11px)] ${none}`}>+ date</span>}>
      {(close) => (
        <>
          <input type="date" defaultValue={c.due ?? ""} aria-label="Due date" className={`${inputCls} mb-1 md:!py-1.5 md:text-[13px]`}
            onKeyDown={(e) => { if (e.key === "Enter") close(); }}
            // Typing a year goes through 0002, 0020, 0202 first.
            onChange={(e) => { if (e.target.value > "2000" && e.target.value !== c.due) save({ due: e.target.value }); }} />
          {pick.map(([l, d]) => <Choice key={l} on={c.due === d} onClick={() => { close(); save({ due: d }); }}>{l}</Choice>)}
          {c.due && <Choice onClick={() => { close(); save({ due: null }); }}>No due date</Choice>}
        </>
      )}
    </Pop>
  );
}

export function PriorityField({ c, blank }: { c: Card; blank?: boolean }) {
  const save = useSave(c);
  const { edits } = useMay(c);
  const chip = c.priority !== "normal" ? <PriorityChip p={c.priority} /> : blank ? <span className={none}>Normal</span> : null;
  if (!edits || !chip) return chip;
  return (
    <Pop label={`Priority: ${c.priority}. Change`} title="Priority" trigger={chip} width={160}>
      {(close) => PRIORITIES.map((p) => <Choice key={p.key} on={p.key === c.priority} onClick={() => { close(); if (p.key !== c.priority) save({ priority: p.key }); }}>{p.key === "normal" ? "Normal" : <PriorityChip p={p.key} />}</Choice>)}
    </Pop>
  );
}

export function SizeField({ c, blank }: { c: Card; blank?: boolean }) {
  const save = useSave(c);
  const { edits } = useMay(c);
  const chip = c.size ? <SizeChip s={c.size} /> : blank ? <span className={none}>–</span> : null;
  if (!edits || !chip) return chip;
  return (
    <Pop label={c.size ? `Task size ${c.size}. Change` : "Set the task size"} title="Task size: how much work is it?" trigger={chip} width={250}>
      {(close) => (
        <>
          {SIZES.map((x) => <Choice key={x} on={x === c.size} onClick={() => { close(); if (x !== c.size) save({ size: x }); }}><SizeChip s={x} /> <span className="font-normal">{SIZE_HINTS[x]}</span></Choice>)}
          {c.size && <Choice onClick={() => { close(); save({ size: null }); }}>No task size</Choice>}
        </>
      )}
    </Pop>
  );
}

/** The box in front of a task. Ticks it off (or sends it for a check); again to reopen. */
export function Tick({ c }: { c: Card }) {
  const { boot, board } = useTasks();
  const move = useMove();
  const untick = useUntick();
  const at = tickTo(boot, board(c.board), c);
  const to = at?.s;
  const sent = !c.closed_at && !!at?.back;  // waiting for someone else's check
  const label = at?.back ? `Put back to ${to!.name}` : c.closed_at ? "Done" : to?.kind === "review" ? "Send for a check" : "Mark done";
  const go = () => {
    if (!to) return;
    if (at?.back) { untick(c, to); return; }
    if (to.kind === "done" && c.subs > c.subs_done) {
      const n = c.subs - c.subs_done;
      toast({ text: `${tsk(c.n)} still has ${n} open subtask${n === 1 ? "" : "s"}. Finish ${n === 1 ? "it" : "them"} first.`, bad: true });
    } else move(c, to, to.kind === "done" ? `${tsk(c.n)} is done.` : `Sent ${tsk(c.n)} for a check.`);
  };
  return (
    <button type="button" role="checkbox" aria-checked={sent ? "mixed" : !!c.closed_at} disabled={!to} onClick={go} title={to ? label : c.closed_at ? undefined : waitText(c) ?? undefined} aria-label={`${label}: ${c.title}`}
      className="group/t relative z-10 -m-2 grid size-9 shrink-0 place-items-center md:-m-1.5 md:size-7">
      <span className={`grid size-5 place-items-center rounded border-2 text-[11px] font-bold leading-none text-white md:size-4 ${c.closed_at ? "border-[#15803d] bg-[#15803d]" : sent ? "border-[#b45309] bg-[#b45309]" : "border-[#b8a378] group-enabled/t:group-hover/t:bg-[color:var(--p-hint-bg)]"}`} aria-hidden>{c.closed_at ? "✓" : sent ? "–" : ""}</span>
    </button>
  );
}
