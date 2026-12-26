"use client";
// The bottom sheets for moving, blocking and asking for help.
import { useEffect, useState } from "react";
import { canMove, firstOf, kindOf, tsk, waitText, type BlockerInput, type Card, type Status } from "@/lib/tasks";
import { change, errMsg, rpc } from "@/lib/tasks-client";
import { bigBtn, btnCta, chipBtn, ErrorLine, inputCls, monoLabel, muted, Sheet, toast } from "./bits";
import { deleteTask } from "../actions";
import { useLinking } from "./Deps";
import { HoldConfirm } from "./hold";
import { useTasks } from "./shell";

const option = (on: boolean) => `block w-full rounded-xl border-2 p-3 text-left ${on ? "border-[color:var(--p-cta-bg)] bg-[color:var(--p-hint-bg)]" : "border-[color:var(--p-border)]"}`;

/** Why is it blocked? `status` is the Blocked status it's being moved to (the team may have more than one). */
export function BlockSheet({ c, status, onClose, onDone }: { c: Card; status?: string; onClose: () => void; onDone?: () => void }) {
  const { refresh } = useTasks();
  const [kind, setKind] = useState<BlockerInput["kind"] | null>(null);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Card[]>([]);
  const [task, setTask] = useState<Card | null>(null);
  const [orders, setOrders] = useState<{ id: string; ref: string; title: string; status: string }[] | null>(null);
  const [order, setOrder] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { rpc<typeof orders>("tsk_orders").then(setOrders).catch(() => setOrders([])); }, []);
  useEffect(() => {
    if (kind !== "task" || !q.trim()) return;
    let live = true;
    const t = setTimeout(() => rpc<Card[]>("tsk_search", { p_q: q }).then((r) => live && setFound((r ?? []).filter((x) => !x.closed_at && x.id !== c.id).slice(0, 8))).catch(() => {}), 250);
    return () => { live = false; clearTimeout(t); };
  }, [q, kind, c.id]);

  const blocker: BlockerInput | null = kind === "task" && task ? { kind, task: task.n } : kind === "purchase" && order ? { kind, purchase: order } : kind === "text" && text.trim() ? { kind, text } : null;
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      if (status && status !== c.status) await change("tsk_move", { p_task: c.id, p_status: status, p_blocker: blocker });
      else await change("tsk_block", { p_task: c.id, p_blocker: blocker });
      refresh(); onDone?.(); onClose();
    } catch (e) { setErr(errMsg(e)); setBusy(false); }
  };
  return (
    <Sheet title="What is it waiting on?" onClose={onClose}>
      <p className={`-mt-2 mb-3 text-sm ${muted}`}>{tsk(c.n)} · {c.title}</p>
      <div className="grid gap-2.5">
        <button type="button" aria-pressed={kind === "task"} onClick={() => setKind("task")} className={option(kind === "task")}>
          <b className="block">Another task</b><span className={`text-sm ${muted}`}>Unblocks itself when that task is done</span></button>
        {kind === "task" && (
          <div>
            <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setTask(null); }} placeholder="Search by name or number" aria-label="Find a task" className={inputCls} />
            <ul className="mt-1 divide-y divide-[color:var(--p-border)]">
              {q.trim() && found.map((x) => (
                <li key={x.id}><button type="button" aria-pressed={task?.id === x.id} onClick={() => setTask(x)}
                  className={`min-h-11 w-full px-2 py-2 text-left text-sm ${task?.id === x.id ? "bg-[color:var(--p-hint-bg)] font-bold" : ""}`}><span className="font-mono text-xs">{tsk(x.n)}</span> {x.title}</button></li>
              ))}
            </ul>
          </div>
        )}
        {(orders === null || orders.length > 0) && (
          <button type="button" aria-pressed={kind === "purchase"} disabled={!orders} onClick={() => setKind("purchase")} className={option(kind === "purchase")}>
            <b className="block">A part on order</b><span className={`text-sm ${muted}`}>Unblocks itself when Purchases marks it received</span></button>
        )}
        {kind === "purchase" && (
          <select autoFocus value={order} onChange={(e) => setOrder(e.target.value)} aria-label="Order" className={inputCls}>
            <option value="">Pick the order</option>
            {orders?.map((o) => <option key={o.id} value={o.id}>{o.ref} {o.title} ({o.status === "submitted" ? "asked for" : o.status})</option>)}
          </select>
        )}
        <button type="button" aria-pressed={kind === "text"} onClick={() => setKind("text")} className={option(kind === "text")}>
          <b className="block">Something else</b><span className={`text-sm ${muted}`}>Type what it is; unblock it yourself later</span></button>
        {kind === "text" && <input autoFocus value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder="e.g. Final logo from the printer" aria-label="Reason" className={inputCls} />}
        <p className={`text-sm ${muted}`}>Stuck and need a person? Use <b>Need help</b> instead.</p>
        <ErrorLine>{err}</ErrorLine>
        <button type="button" disabled={!blocker || busy} onClick={save} className={`${bigBtn} bg-[#b91c1c] text-white`}>{busy ? "Saving…" : "Mark blocked"}</button>
      </div>
    </Sheet>
  );
}

export function HelpSheet({ c, onClose }: { c: Card; onClose: () => void }) {
  const { run, board } = useTasks();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    const r = await run("tsk_help", { p_task: c.id, p_note: note }, `Asked for help. The people who run ${board(c.board)?.name} have been told.`);
    if (r !== undefined) onClose(); else setBusy(false);
  };
  return (
    <Sheet title="Need help?" onClose={onClose}>
      <p className={`-mt-2 mb-3 text-sm ${muted}`}>{tsk(c.n)} · {c.title}</p>
      <form onSubmit={(e) => { e.preventDefault(); send(); }} className="grid gap-3">
        <label className="grid gap-1.5"><span className={monoLabel}>What are you stuck on? (optional)</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={500} placeholder="e.g. The bearing won't press in" className={inputCls} /></label>
        <button disabled={busy} className={`${btnCta} ${bigBtn}`}>{busy ? "Sending…" : "Ask for help"}</button>
        <p className={`text-center text-xs ${muted}`}>The task stays where it is, so you can keep working on it.</p>
      </form>
    </Sheet>
  );
}

/** Every status this person may move the card to, as big buttons. */
export function MoveSheet({ c, onClose, onMove, onBlock, onHelp, onPlace, onDelete }: { c: Card; onDelete?: () => void; onPlace?: (to: { group: string | null; parent: null; before: null }) => void; onClose: () => void; onMove: (s: Status) => void; onBlock: (s: Status) => void; onHelp?: () => void }) {
  const { uid, boot, board } = useTasks();
  const link = useLinking();
  const waiting = c.closed_at ? null : waitText(c);
  const b = board(c.board);
  const groups = !b || b.archived || !onPlace ? [] : b.manages ? [...b.groups, ...(b.groups.length ? [{ id: "", name: "No group", color: "#a8a29e" }] : [])] : c.lead ? b.groups.filter((g) => g.leads?.includes(uid)) : [];
  const options = b ? boot.statuses.filter((s) => canMove(boot, b, c, s)) : [];
  const checked = b?.review && !options.some((s) => s.kind === "done") && kindOf(boot.statuses, c.status) !== "done";
  return (
    <Sheet title="Move it to" onClose={onClose}>
      <p className={`-mt-2 mb-3 text-sm ${muted}`}>{tsk(c.n)} · {c.title}</p>
      <div className="grid gap-2">
        {options.map((s) => (
          <button key={s.id} type="button" disabled={s.id === c.status} onClick={() => { onClose(); if (s.kind === "blocked") onBlock(s); else onMove(s); }}
            className="flex min-h-12 items-center gap-3 rounded-xl border-2 border-[color:var(--p-border)] px-4 text-left font-semibold disabled:opacity-60">
            <span className="size-3 rounded-full" style={{ background: s.color }} aria-hidden />{s.name}{s.kind === "blocked" && "…"}
            {s.id === c.status && <span className={`ml-auto text-xs font-normal ${muted}`}>It&apos;s here now</span>}
          </button>
        ))}
        {!options.length && <p className="text-sm">Only the people on this task, or who run its board, can move it.</p>}
        {waiting && <p className={`text-xs ${muted}`}>⏳ {waiting}.</p>}
        {checked && !waiting && options.length > 0 && <p className={`text-xs ${muted}`}>{firstOf(boot.statuses, "done")?.name} isn&apos;t listed because this board checks finished work: someone else who runs it closes the task.</p>}
        {onHelp && !c.closed_at && !c.help && <button type="button" onClick={() => { onClose(); onHelp(); }} className="mt-1 min-h-12 rounded-xl border-2 border-[#b45309] px-4 font-bold text-[#92400e]">✋ Need help</button>}
        {!c.closed_at && options.length > 0 && <button type="button" onClick={() => { onClose(); link.open(c); }} className="min-h-12 rounded-xl border-2 border-[color:var(--p-border)] px-4 font-semibold">⇢ Add a dependency</button>}
      </div>
      {onPlace && (groups.length > 0 || (c.parent && b?.manages)) && (
        <div className="mt-4 grid gap-2">
          <span className={monoLabel}>Group</span>
          <div className="flex flex-wrap gap-1.5">
            {groups.map((g) => {
              const here = !c.parent && (c.group ?? "") === g.id;
              return <button key={g.id} type="button" aria-pressed={here} disabled={here} onClick={() => { onClose(); onPlace({ group: g.id || null, parent: null, before: null }); }} className={`${chipBtn(here)} inline-flex min-h-10 items-center gap-2`}><span className="size-2.5 rounded-full" style={{ background: g.color }} aria-hidden />{g.name}</button>;
            })}
          </div>
          {c.parent && <p className={`text-xs ${muted}`}>Picking a group makes it a main task there, instead of part of {c.up?.title}.</p>}
          {c.parent && !groups.length && <button type="button" onClick={() => { onClose(); onPlace({ group: null, parent: null, before: null }); }} className={`${chipBtn(false)} min-h-10`}>Make it a main task</button>}
        </div>
      )}
      {onDelete && c.del && !b?.archived && <button type="button" onClick={onDelete} className="mt-4 min-h-10 text-sm font-semibold text-[color:var(--t-late)]">Delete this task…</button>}
    </Sheet>
  );
}

/** "Are you sure?" for a task, and deleting it. */
export function DeleteTask({ c, onClose, onDone }: { c: Card; onClose: () => void; onDone?: () => void }) {
  const { uid, board, person, refresh } = useTasks();
  const [busy, setBusy] = useState(false);
  const name = (id: string) => person(id)?.name ?? "a former member";
  const maker = c.created_by && c.created_by !== uid ? name(c.created_by) : null;
  const helpers = (c.subs_by ?? []).filter((id) => id !== uid).map(name);
  const go = async () => {
    setBusy(true);
    const r = await deleteTask(c.id).catch(() => ({ error: "No connection. Nothing was deleted; try again." }));
    setBusy(false);
    if (r.error) { toast({ text: r.error, bad: true }); return; }
    toast({ text: `${tsk(c.n)} deleted.` });
    refresh();
    onClose();
    onDone?.();
  };
  return (
    <HoldConfirm title={`Delete ${tsk(c.n)}?`} busy={busy} onConfirm={go} onCancel={onClose}>
      <b className="block">{c.title}</b>{c.subs > 0 && <b>Its {c.subs === 1 ? "subtask is" : `${c.subs} subtasks are`} deleted with it. </b>}
      {(maker || helpers.length > 0) && (
        <span className="my-2 block rounded-[10px] bg-[#fef3c7] px-3 py-2 text-[#92400e]">
          <b className="block">⚠{"\uFE0E"} This includes someone else&apos;s work.</b>
          {maker && <span className="block">{maker} made this task, not you.</span>}
          {helpers.length > 0 && <span className="block">{helpers.join(", ")} added subtasks to it.</span>}
        </span>
      )}
      Its checklist, comments and files go too. {board(c.board)?.manages ? "You can restore it for 30 days, under Deleted on the board." : "Someone who runs the board can restore it for 30 days."}
    </HoldConfirm>
  );
}

/** Move / Block / Help for a card anywhere in the app: `open(card)` shows the choices. */
export function useCardSheets(onMove?: (c: Card, s: Status) => void, onPlace?: (c: Card, to: { group: string | null; parent: null; before: null }) => void) {
  const { run } = useTasks();
  const [at, setAt] = useState<{ c: Card; what: "move" | "block" | "help" | "delete"; status?: string } | null>(null);
  const close = () => setAt(null);
  const place = onPlace ?? ((c: Card, to: { group: string | null }) => { run("tsk_place", { p_task: c.id, p_group: to.group }, "Moved."); });
  const move = onMove ?? ((c: Card, s: Status) => { run("tsk_move", { p_task: c.id, p_status: s.id }, `Moved to ${s.name}.`); });
  const sheets = at && (at.what === "move"
    ? <MoveSheet c={at.c} onClose={close} onMove={(s) => move(at.c, s)} onBlock={(s) => setAt({ c: at.c, what: "block", status: s.id })} onHelp={() => setAt({ c: at.c, what: "help" })} onPlace={(to) => place(at.c, to)} onDelete={() => setAt({ c: at.c, what: "delete" })} />
    : at.what === "block" ? <BlockSheet c={at.c} status={at.status} onClose={close} onDone={() => toast({ text: "Marked blocked." })} />
      : at.what === "delete" ? <DeleteTask c={at.c} onClose={close} />
      : <HelpSheet c={at.c} onClose={close} />);
  return { sheets, open: (c: Card) => setAt({ c, what: "move" }), block: (c: Card, status?: string) => setAt({ c, what: "block", status }), help: (c: Card) => setAt({ c, what: "help" }) };
}

export function MoreButton({ c, onClick }: { c: Card; onClick: () => void }) {
  return <button type="button" onClick={onClick} aria-label={`Move or delete ${tsk(c.n)}`} className="-my-1.5 -mr-1.5 grid size-9 place-items-center rounded-lg text-xl font-bold leading-none text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)]">⋯</button>;
}
