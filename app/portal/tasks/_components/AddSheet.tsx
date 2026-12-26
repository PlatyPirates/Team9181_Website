"use client";
import { useMemo, useState } from "react";
import { addDays, firstOf, kindOf, nextDow, parseQuick, PRIORITIES, SIZE_HINTS, SIZES, todayCT, tsk, type Priority } from "@/lib/tasks";
import { bigBtn, btnCta, chipBtn, ErrorLine, inputCls, monoLabel, muted, PeoplePicker, Sheet, toast } from "./bits";
import { change, errMsg } from "@/lib/tasks-client";
import { useTasks } from "./shell";
import { useTemplates } from "./Templates";

export interface AddDefaults { board?: string; status?: string; title?: string; group?: string }

/** Boards to offer first: the person's own sub-teams, then ones they run. */
export function useBoardChoices() {
  const { boot } = useTasks();
  return useMemo(() => {
    const own = (b: { subteam: string | null }) => (b.subteam && boot.subteams?.includes(b.subteam) ? 0 : 1);
    return boot.boards.filter((b) => !b.archived).sort((a, b) => own(a) - own(b) || Number(b.manages) - Number(a.manages));
  }, [boot]);
}

export function AddSheet({ defaults, onClose }: { defaults: AddDefaults; onClose: () => void }) {
  const { boot, board, status, refresh, can } = useTasks();
  const boards = useBoardChoices();
  const today = todayCT();
  const [text, setText] = useState(defaults.title ?? "");
  const [bid, setBid] = useState(defaults.board ?? boards[0]?.id ?? "");
  const [gid, setGid] = useState(defaults.group ?? "");
  const [due, setDue] = useState("");
  const [pickDate, setPickDate] = useState(false);
  const [who, setWho] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const [find, setFind] = useState("");
  const [priority, setPriority] = useState<Priority>("normal");
  const [size, setSize] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [tpl, setTpl] = useState("");
  const { data: templates } = useTemplates();
  const b = board(bid);
  const mgr = !!b && (b.manages || b.groups.some((g) => g.id === gid && g.leads?.includes(boot.me)));
  const stat = defaults.status && kindOf(boot.statuses, defaults.status) !== "blocked" ? defaults.status : undefined;
  const q = parseQuick(text, boot.people, boot.me, today);
  const everyone = Array.from(new Set([...who, ...q.who]));
  const dueOn = due || q.due || "";
  const pri = priority !== "normal" ? priority : q.priority ?? "normal";
  const quickDates: [string, string][] = [["Today", today], ["Tomorrow", addDays(today, 1)], ["Saturday", nextDow(addDays(today, 2), 6)], ["In a week", addDays(today, 7)]];
  const people = boot.people.filter((p) => p.name.toLowerCase().includes(find.trim().toLowerCase()) && (!b?.staff_only || p.role !== "student"));

  const offered = mgr ? (templates ?? []).filter((x) => x.kind === "task" && (!x.board || x.board === bid)) : [];
  const from = offered.find((x) => x.id === tpl);

  const save = async () => {
    setBusy(true); setErr(null);
    try {
      if (from) {
        const { id, n } = await change<{ id: string; n: number }>("tsk_use_template", { p_template: from.id, p_board: bid, p_group: b?.groups.some((g) => g.id === gid) ? gid : null, p_title: q.title || null, p_due: dueOn || null });
        for (const m of everyone) await change("tsk_assign", { p_task: id, p_member: m, p_on: true });
        toast({ text: `Added ${tsk(n)} to ${b?.name}.` });
        refresh();
        onClose();
        return;
      }
      const r = await change<{ n: number; idea: boolean }>("tsk_create", { p: { board: bid, group: b?.groups.some((g) => g.id === gid) ? gid : "", title: q.title, status: mgr ? stat ?? null : null, who: mgr ? everyone : [], labels: q.labels, due: dueOn, priority: pri, size } });
      toast({ text: r.idea ? `Suggested ${tsk(r.n)}. Someone who runs ${b?.name} will look at it.` : `Added ${tsk(r.n)} to ${b?.name}.` });
      refresh();
      onClose();
    } catch (e) { setErr(errMsg(e)); setBusy(false); }
  };

  if (!mgr && !can("propose") && !boards.some((x) => x.manages)) {
    return <Sheet title="New task" onClose={onClose}><p className="text-sm">You can&apos;t add tasks. Ask a mentor or Lead.</p></Sheet>;
  }
  return (
    <Sheet title={mgr ? "New task" : "Suggest a task"} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="grid gap-4">
        <div>
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} required={!from} placeholder={from?.kind === "task" ? from.payload.title : "What needs doing?"} aria-label="Task" className={`${inputCls} text-base`} />
          <p className={`mt-1 text-xs ${muted}`}>{mgr ? "Shortcuts: @leo assigns, #machining labels, !fri or !high sets it." : "Shortcuts: !fri sets a due date, !high the priority."}</p>
        </div>
        <fieldset><legend className={monoLabel}>Board</legend>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {boards.map((x) => <button key={x.id} type="button" aria-pressed={x.id === bid} onClick={() => setBid(x.id)} className={chipBtn(x.id === bid)}>{x.name}</button>)}
          </div>
        </fieldset>
        {!!b?.groups.length && (
          <label className="grid gap-1.5"><span className={monoLabel}>Group</span>
            <select value={gid} onChange={(e) => setGid(e.target.value)} className={inputCls}><option value="">No group</option>{b.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
        )}
        <fieldset><legend className={monoLabel}>Due</legend>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {quickDates.map(([l, d]) => <button key={l} type="button" aria-pressed={dueOn === d} onClick={() => { setDue(due === d ? "" : d); setPickDate(false); }} className={chipBtn(dueOn === d)}>{l}</button>)}
            <button type="button" aria-pressed={pickDate} onClick={() => setPickDate((v) => !v)} className={chipBtn(pickDate)}>Pick…</button>
          </div>
          {(pickDate || (dueOn && !quickDates.some(([, d]) => d === dueOn))) && <input type="date" value={dueOn} onChange={(e) => setDue(e.target.value)} aria-label="Due date" className={`${inputCls} mt-2`} />}
        </fieldset>
        {mgr && (
          <fieldset><legend className={monoLabel}>Who</legend>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <button type="button" aria-pressed={everyone.includes(boot.me)} onClick={() => setWho((w) => (w.includes(boot.me) ? w.filter((x) => x !== boot.me) : [...w, boot.me]))} className={chipBtn(everyone.includes(boot.me))}>Me</button>
              {everyone.filter((x) => x !== boot.me).map((x) => (
                <button key={x} type="button" onClick={() => setWho((w) => w.filter((y) => y !== x))} className={chipBtn(true)}>{boot.people.find((p) => p.id === x)?.name}{who.includes(x) ? " ×" : ""}</button>
              ))}
              <button type="button" aria-expanded={picking} onClick={() => setPicking((v) => !v)} className={chipBtn(false)}>Pick…</button>
            </div>
            {!everyone.length && <p className={`mt-1 text-xs ${muted}`}>Nobody yet: anyone on the team can pick it up.</p>}
            {picking && <div className="mt-2">
              <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find someone" aria-label="Find someone" className={inputCls} />
              <PeoplePicker people={people} picked={who} onToggle={(id) => setWho((w) => (w.includes(id) ? w.filter((x) => x !== id) : [...w, id]))} />
            </div>}
          </fieldset>
        )}
        {offered.length > 0 && (
          <label className="grid gap-1.5"><span className={monoLabel}>Template</span>
            <select value={from ? tpl : ""} onChange={(e) => setTpl(e.target.value)} className={inputCls}><option value="">None: a blank task</option>{offered.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        )}
        {!from && <div className="grid grid-cols-2 gap-3">
          <label className="grid gap-1.5"><span className={monoLabel}>Priority</span>
            <select value={pri} onChange={(e) => setPriority(e.target.value as Priority)} className={inputCls}>{PRIORITIES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</select></label>
          <label className="grid gap-1.5"><span className={monoLabel}>Task size</span>
            <select value={size} onChange={(e) => setSize(e.target.value)} className={inputCls}><option value="">Not set</option>{SIZES.map((s) => <option key={s} value={s}>{s} · {SIZE_HINTS[s]}</option>)}</select></label>
        </div>}
        <ErrorLine>{err}</ErrorLine>
        <button type="submit" disabled={busy || (!q.title && !from) || !b} className={`${btnCta} ${bigBtn}`}>{busy ? "Saving…" : mgr ? "Add task" : "Suggest it"}</button>
        <p className={`text-center text-xs ${muted}`}>
          {from ? "Comes with the template's checklist, subtasks and description." : mgr ? `Goes to ${(stat && status(stat)?.name) || firstOf(boot.statuses, "ready")?.name}. Add a description, checklist and files after it's saved.` : `It goes to ${firstOf(boot.statuses, "idea")?.name ?? "the board"} for someone who runs ${b?.name ?? "the board"} to accept.`}
        </p>
      </form>
    </Sheet>
  );
}

/** One-line add for desktop. On a board column it adds straight there. */
export function QuickAdd({ board: fixed, status, compact }: { board?: string; status?: string; compact?: boolean }) {
  const { boot, board, run } = useTasks();
  const boards = useBoardChoices();
  const [text, setText] = useState("");
  const [bid, setBid] = useState(fixed ?? boards[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const b = board(fixed ?? bid);
  const add = async () => {
    const q = parseQuick(text, boot.people, boot.me, todayCT());
    if (!q.title || !b) return;
    setBusy(true);
    const r = await run<{ n: number; idea: boolean }>("tsk_create", { p: { board: b.id, title: q.title, status: b.manages ? status ?? null : null, who: q.who, labels: q.labels, due: q.due ?? "", priority: q.priority ?? "normal" } });
    setBusy(false);
    if (!r) return;
    setText("");
    if (!fixed) toast({ text: r.idea ? `Suggested ${tsk(r.n)} on ${b.name}.` : `Added ${tsk(r.n)} to ${b.name}.` });
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); add(); }} className="flex gap-2">
      {compact ? (
        <textarea value={text} onChange={(e) => setText(e.target.value.replace(/\n/g, " "))} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} disabled={busy} rows={2} maxLength={300}
          aria-label="Add a task" title="@leo assigns, #machining labels, !fri or !high sets it" placeholder="+ Add a task… @name #label !fri"
          className="w-full resize-none rounded-[10px] border border-dashed border-[color:var(--t-dash)] bg-transparent [[data-portal-theme=heritage]_&]:bg-[color:var(--p-input-bg)] px-2.5 py-2 text-[13px] leading-snug text-[color:var(--p-text)] placeholder:text-[color:var(--t-muted)]" />
      ) : (
        <input value={text} onChange={(e) => setText(e.target.value)} disabled={busy} maxLength={300} aria-label="Quick add a task" title="@leo assigns, #machining labels, !fri or !high sets it"
          placeholder="+ Quick add…  e.g. Cut wheel spacers @me #Machining !fri" className={`${inputCls} border-dashed text-sm`} />
      )}
      {!fixed && <select value={bid} onChange={(e) => setBid(e.target.value)} aria-label="Board" className={`${inputCls} !w-44 shrink-0`}>{boards.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}
    </form>
  );
}
