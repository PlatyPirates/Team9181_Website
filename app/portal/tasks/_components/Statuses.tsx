"use client";
import { useState } from "react";
import { COLORS, KINDS, type Kind, type Status } from "@/lib/tasks";
import { rpc, useList } from "@/lib/tasks-client";
import { bigBtn, box, btnCta, btnGhost, btnSmall, ColorPick, inputCls, lbl, Sheet, StatusChip } from "./bits";
import { HoldButton } from "./hold";
import { AdminNav, ErrorBox, TaskPage, useTasks } from "./shell";

/** Add, rename, recolor, reorder and delete the statuses. Every board uses the same ones. */
export default function Statuses() {
  const { uid, boot, can, run, version } = useTasks();
  const { data: use } = useList<Record<string, number> | null>(uid, "use", () => rpc("tsk_status_use"), version);
  const [edit, setEdit] = useState<Partial<Status> | null>(null);
  const [gone, setGone] = useState<Status | null>(null);
  const [order, setOrder] = useState<string[] | null>(null);
  if (!can("statuses")) return <TaskPage title="Statuses"><ErrorBox>You can&apos;t change the statuses. Ask a Lead.</ErrorBox></TaskPage>;
  const list = order ? order.flatMap((id) => boot.statuses.find((s) => s.id === id) ?? []) : boot.statuses;
  const shift = async (i: number, by: 1 | -1) => {
    const ids = list.map((s) => s.id);
    [ids[i], ids[i + by]] = [ids[i + by]!, ids[i]!];
    setOrder(ids);
    if ((await run("tsk_order_statuses", { p_ids: ids })) === undefined) setOrder(null);
  };
  return (
    <TaskPage title="Statuses" sub="The columns on every board, left to right." actions={<AdminNav />}>
      <ul className={`${box} max-w-3xl`}>
        {list.map((s, i) => (
          <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[color:var(--t-row-line)] px-3.5 py-3 text-sm last:border-b-0">
            <span className="flex gap-1">
              <button type="button" disabled={!i} onClick={() => shift(i, -1)} aria-label={`Move ${s.name} left`} className={`${btnSmall} disabled:opacity-30`}>↑</button>
              <button type="button" disabled={i === list.length - 1} onClick={() => shift(i, 1)} aria-label={`Move ${s.name} right`} className={`${btnSmall} disabled:opacity-30`}>↓</button>
            </span>
            <span className="min-w-[9rem] flex-1"><StatusChip s={s} /><span className="mt-1 block text-xs text-[color:var(--t-muted)]">{KINDS.find((k) => k.key === s.kind)?.label}{use ? ` · ${use[s.id] ?? 0} task${use[s.id] === 1 ? "" : "s"}` : ""}</span></span>
            <span className="flex gap-1.5"><button type="button" onClick={() => setEdit(s)} className={btnSmall}>Edit</button><button type="button" onClick={() => setGone(s)} className={btnSmall}>Delete</button></span>
          </li>
        ))}
      </ul>
      <button type="button" disabled={list.length >= 12} onClick={() => setEdit({ name: "", color: COLORS[4], kind: "active" })} className={`${btnGhost} mt-3`}>+ Add a status</button>
      <p className="mt-3 max-w-3xl text-[13px] text-[color:var(--t-muted)]">Boards need at least one “Ready to start” and one “Finished” status, and can have up to 12 in all. “Needs help” isn&apos;t a status: it&apos;s a button on the task, so the task keeps its place.</p>
      {edit && <EditStatus s={edit} onClose={() => setEdit(null)} onSaved={() => setOrder(null)} />}
      {gone && <DeleteStatus s={gone} count={use?.[gone.id] ?? 0} onClose={() => setGone(null)} onDone={() => setOrder(null)} />}
    </TaskPage>
  );
}

function EditStatus({ s, onClose, onSaved }: { s: Partial<Status>; onClose: () => void; onSaved: () => void }) {
  const { run } = useTasks();
  const [name, setName] = useState(s.name ?? "");
  const [color, setColor] = useState(s.color ?? COLORS[0]!);
  const [kind, setKind] = useState<Kind>(s.kind ?? "active");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const r = await run("tsk_save_status", { p: { id: s.id ?? "", name, color, kind } }, s.id ? "Status saved." : "Status added.");
    setBusy(false);
    if (r !== undefined) { onSaved(); onClose(); }
  };
  return (
    <Sheet title={s.id ? `Edit ${s.name}` : "Add a status"} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="grid gap-4 text-sm">
        <label className="grid gap-1.5"><span className={lbl}>Name</span><input value={name} onChange={(e) => setName(e.target.value)} required maxLength={30} placeholder="e.g. Testing" className={inputCls} /></label>
        <div className="grid gap-1.5"><span className={lbl}>Color</span><ColorPick value={color} colors={COLORS.includes(color) ? COLORS : [color, ...COLORS]} onPick={setColor} /></div>
        <fieldset className="grid gap-2"><legend className={`${lbl} mb-1.5`}>What it means</legend>
          {KINDS.map((k) => (
            <label key={k.key} className="flex items-start gap-2"><input type="radio" name="kind" className="mt-1" checked={kind === k.key} onChange={() => setKind(k.key)} /><span><b className="block">{k.label}</b><span className="text-[color:var(--t-muted)]">{k.hint}</span></span></label>
          ))}
        </fieldset>
        <button disabled={busy || !name.trim()} className={`${btnCta} ${bigBtn}`}>{busy ? "Saving…" : "Save"}</button>
      </form>
    </Sheet>
  );
}

function DeleteStatus({ s, count, onClose, onDone }: { s: Status; count: number; onClose: () => void; onDone: () => void }) {
  const { boot, run } = useTasks();
  const others = boot.statuses.filter((x) => x.id !== s.id && (x.kind !== "blocked" || s.kind === "blocked"));
  const [to, setTo] = useState((others.find((x) => x.kind === s.kind) ?? others.find((x) => x.kind === "ready") ?? others[0])?.id ?? "");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    const r = await run("tsk_delete_status", { p_id: s.id, p_to: count ? to : null }, `${s.name} deleted.`);
    setBusy(false);
    if (r !== undefined) { onDone(); onClose(); }
  };
  return (
    <Sheet title={`Delete ${s.name}?`} onClose={onClose}>
      <div className="grid gap-4 text-sm">
        {count > 0
          ? <label className="grid gap-1.5"><span>{count} task{count === 1 ? " is" : "s are"} in it, finished and archived ones included. Move {count === 1 ? "it" : "them"} to:</span>
            <select value={to} onChange={(e) => setTo(e.target.value)} className={inputCls}>{others.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          : <p>No tasks are in it.</p>}
        <div className="flex gap-2"><button type="button" onClick={onClose} className={`${btnGhost} flex-1`}>Cancel</button><HoldButton busy={busy} onHeld={go} className="min-h-12 flex-1" /></div>
      </div>
    </Sheet>
  );
}
