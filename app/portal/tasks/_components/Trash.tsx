"use client";
import { useState } from "react";
import { tsk, type Board, type TrashItem } from "@/lib/tasks";
import { rpc, useList } from "@/lib/tasks-client";
import { eraseTrash } from "../actions";
import { btnSmall, Loading, Sheet, toast } from "./bits";
import { HoldConfirm } from "./hold";
import { ErrorBox, useTasks } from "./shell";

const DAYS = 30;
const KIND: Record<TrashItem["kind"], string> = { task: "Task", group: "Group", column: "Column", label: "Label", file: "File" };
const some = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Chicago" });
const left = (iso: string) => Math.max(0, Math.ceil(DAYS - (Date.now() - Date.parse(iso)) / 86400000));

/** What was deleted from a board in the last 30 days, for the people who run it to put back. Leads can erase it early. */
export function TrashSheet({ b, onClose }: { b: Board; onClose: () => void }) {
  const { uid, boot, version, person, run, refresh } = useTasks();
  const { data, error } = useList(uid, `trash:${b.id}`, () => rpc<TrashItem[]>("tsk_trash_list", { p_board: b.id }), version);
  const [busy, setBusy] = useState<string | null>(null);
  const [gone, setGone] = useState<TrashItem[] | null>(null);
  const restore = async (x: TrashItem) => {
    setBusy(x.id);
    const r = await run<{ name: string }>("tsk_restore", { p_id: x.id });
    setBusy(null);
    if (r) toast({ text: `${r.name} is back.` });
  };
  const erase = async () => {
    const r = await eraseTrash(gone!.map((x) => x.id)).catch(() => ({ error: "No connection. Nothing was erased; try again." }));
    setGone(null);
    toast(r.error ? { text: r.error, bad: true } : { text: "Erased." });
    refresh();
  };
  const about = (x: TrashItem) => [
    x.kind === "task" ? `${tsk(x.n ?? 0)}${x.subs ? ` and ${some(x.subs, "subtask")}` : ""}` : x.kind === "file" ? `from ${tsk(x.n ?? 0)} ${x.task}` : x.tasks ? `${x.kind === "group" ? "held" : "on"} ${some(x.tasks, "task")}` : null,
    x.kind === "task" && x.made && x.made !== x.by ? `made by ${person(x.made)?.name ?? "a former member"}` : null,
    `deleted by ${person(x.by)?.name ?? "a former member"} ${day(x.at)}`,
    `${some(left(x.at), "day")} left`,
  ].filter(Boolean).join(" · ");
  return (
    <Sheet title={`Deleted from ${b.name}`} onClose={onClose}>
      <div className="grid gap-3 text-sm">
        <p className="text-[color:var(--t-muted)]">Tasks, groups, columns, labels and files stay here for {DAYS} days. Restoring one brings back everything that was in it.</p>
        {error && <ErrorBox>{error}</ErrorBox>}
        {!data ? !error && <Loading /> : !data.length ? <p>Nothing was deleted in the last {DAYS} days.</p> : (
          <ul className="rounded-xl border border-[color:var(--p-border)]">
            {data.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-2 border-b border-[color:var(--t-row-line)] px-3 py-2.5 last:border-b-0">
                <div className="min-w-40 flex-1">
                  <span className="mr-1.5 rounded-[10px] bg-[color:var(--t-chip)] px-2 py-0.5 text-[11px] font-semibold text-[color:var(--t-chip-text)]">{KIND[x.kind]}</span><b className="break-words">{x.name}</b>
                  <span className="mt-0.5 block text-xs text-[color:var(--t-muted)]">{about(x)}</span>
                </div>
                {!b.archived && <button type="button" disabled={!!busy} onClick={() => restore(x)} aria-label={`Restore ${x.name}`} className={btnSmall}>{busy === x.id ? "Restoring…" : "Restore"}</button>}
                {boot.lead && <button type="button" onClick={() => setGone([x])} aria-label={`Erase ${x.name} for good`} title="Erase for good" className={btnSmall}>×</button>}
              </li>
            ))}
          </ul>
        )}
        {boot.lead && !!data && data.length > 1 && <button type="button" onClick={() => setGone(data)} className={`${btnSmall} justify-self-start`}>Erase all {data.length} for good…</button>}
      </div>
      {gone && <HoldConfirm title={gone.length === 1 ? `Erase ${gone[0]!.name} for good?` : `Erase all ${gone.length} for good?`} label="Hold to erase" onConfirm={erase} onCancel={() => setGone(null)}>Nobody can restore {gone.length === 1 ? "it" : "them"} after this.</HoldConfirm>}
    </Sheet>
  );
}
