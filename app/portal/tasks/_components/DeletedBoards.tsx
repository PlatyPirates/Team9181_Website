"use client";
import { useState } from "react";
import { tsk, type DeletedBoard } from "@/lib/tasks";
import { rpc, useList } from "@/lib/tasks-client";
import { box, btnSmall, Loading } from "./bits";
import { HoldConfirm } from "./hold";
import { AdminNav, ErrorBox, TaskPage, useTasks } from "./shell";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" });
const loadHistory = () => rpc<DeletedBoard[] | null>("tsk_board_history");

/** What was on boards that were deleted for good. Leads read it; the team admin can erase it. */
export default function DeletedBoards() {
  const { uid, boot, run, version } = useTasks();
  const { data, error } = useList(uid, "deleted", loadHistory, version);
  const [gone, setGone] = useState<DeletedBoard[] | null>(null);
  if (!boot.lead) return <TaskPage title="Deleted boards"><ErrorBox>Only Leads can see this.</ErrorBox></TaskPage>;
  const erase = async () => { if ((await run("tsk_erase_history", { p_ids: gone!.map((d) => d.id) }, "Erased.")) !== undefined) setGone(null); };
  return (
    <TaskPage title="Deleted boards" sub={boot.admin ? "A record of each board that was deleted. You can erase it." : "A record of each board that was deleted. The team admin can erase it."} actions={<AdminNav />}>
      {error && <ErrorBox>{error}</ErrorBox>}
      {!data ? !error && <Loading /> : !data.length ? <p className={`${box} max-w-3xl p-4 text-sm text-[color:var(--t-muted)]`}>Nothing here.</p> : (
        <>
          {boot.admin && data.length > 1 && <button type="button" onClick={() => setGone(data)} className={`${btnSmall} mb-3`}>Erase all {data.length}</button>}
          <ul className={`${box} max-w-3xl`}>
            {data.map((d) => (
              <li key={d.id} className="flex items-start gap-3 border-b border-[color:var(--t-row-line)] px-3.5 py-3 text-sm last:border-b-0">
                <details className="min-w-0 flex-1">
                  <summary className="cursor-pointer break-words"><span aria-hidden className="mr-1.5 inline-block size-2.5 rounded-full" style={{ background: d.color }} /><b>{d.name}</b>
                    <span className="mt-0.5 block text-xs text-[color:var(--t-muted)]">{d.season} season · {d.tasks.length} task{d.tasks.length === 1 ? "" : "s"} · deleted {day(d.deleted_at)} by {d.deleted_by ?? "a former member"}</span></summary>
                  <p className="mt-2 text-xs text-[color:var(--t-muted)]">Made {day(d.made_at)}{d.made_by ? ` by ${d.made_by}` : ""}</p>
                  <ul className="mt-1.5 grid gap-1 text-[13px]">
                    {d.tasks.map((t) => <li key={t.n} className="break-words"><span className="font-mono text-xs text-[color:var(--t-muted)]">{tsk(t.n)}</span> {t.title} <span className="text-xs text-[color:var(--t-muted)]">· {[t.status, t.group, t.sub && "subtask", t.who.join(", ")].filter(Boolean).join(" · ")}</span></li>)}
                  </ul>
                </details>
                {boot.admin && <button type="button" onClick={() => setGone([d])} aria-label={`Erase the record of ${d.name}`} className={btnSmall}>Erase</button>}
              </li>
            ))}
          </ul>
        </>
      )}
      {gone && <HoldConfirm title={gone.length === 1 ? `Erase the record of ${gone[0]!.name}?` : `Erase all ${gone.length} records?`} label="Hold to erase" onConfirm={erase} onCancel={() => setGone(null)}>Nothing will show that {gone.length === 1 ? "it" : "they"} existed. This can&apos;t be undone.</HoldConfirm>}
    </TaskPage>
  );
}
