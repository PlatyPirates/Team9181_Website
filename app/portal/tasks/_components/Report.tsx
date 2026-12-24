"use client";
// Who finished what in a season. For Leads.
import { useCallback, useState } from "react";
import { downloadCsv } from "@/lib/inventory-client";
import { tsk } from "@/lib/tasks";
import { rpc, useList } from "@/lib/tasks-client";
import { box, btnGhost, inputCls, lbl, Loading } from "./bits";
import { plain } from "./Progress";
import { AdminNav, ErrorBox, TaskPage, useTasks } from "./shell";

interface ReportData {
  season: string; seasons: string[]; boards: { name: string; color: string; done: number; open: number; late: number }[];
  people: { id: string; name: string; done: number; due: number; ontime: number; open: number; tasks: { n: number; title: string; board: string; on: string }[] }[];
}

export default function Report() {
  const { uid, boot, version } = useTasks();
  const [season, setSeason] = useState(boot.season);
  const load = useCallback(() => (boot.lead ? rpc<ReportData>("tsk_report", { p_season: season }) : Promise.resolve(null)), [boot.lead, season]);
  const { data, error } = useList<ReportData | null>(uid, `report:${season}`, load, version);
  if (!boot.lead) return <TaskPage title="Season report"><ErrorBox>Only Leads can see this.</ErrorBox></TaskPage>;
  const save = () => data && downloadCsv(`tasks-${data.season}.csv`, [["Person", "Task", "Title", "Board", "Finished"], ...data.people.flatMap((p) => p.tasks.map((t) => [plain(p.name), tsk(t.n), plain(t.title), plain(t.board), t.on]))]);
  const num = "px-3 py-2 text-right tabular-nums", muted = "text-[color:var(--t-muted)]";
  return (
    <TaskPage title="Season report" sub="Who finished what. A task with two people counts for both." actions={<AdminNav />}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <select value={season} onChange={(e) => setSeason(e.target.value)} aria-label="Season" className={`${inputCls} !w-36`}>{(data?.seasons ?? [season]).map((s) => <option key={s}>{s}</option>)}</select>
        <button type="button" disabled={!data?.people.length} onClick={save} className={btnGhost}>Download CSV</button>
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      {!data ? !error && <Loading /> : (
        <div className="grid max-w-4xl grid-cols-1 gap-7">
          <section aria-label="Boards"><h2 className={`mb-2 font-body ${lbl}`}>Boards</h2>
            <div className={`${box} overflow-x-auto`}><table className="w-full text-sm"><thead><tr className={`text-xs ${muted}`}><th className="px-3 py-2 text-left">Board</th><th className={num}>Done</th><th className={num}>Finished late</th><th className={num}>Still open</th></tr></thead>
              <tbody>{data.boards.map((b) => <tr key={b.name} className="border-t border-[color:var(--t-row-line)]"><td className="px-3 py-2 font-semibold"><span aria-hidden className="mr-2 inline-block size-2.5 rounded-full" style={{ background: b.color }} />{b.name}</td><td className={num}>{b.done}</td><td className={num}>{b.late}</td><td className={num}>{b.open}</td></tr>)}</tbody></table></div></section>
          <section aria-label="People"><h2 className={`mb-2 font-body ${lbl}`}>People</h2>
            <ul className={box}>
              {data.people.map((p) => (
                <li key={p.id} className="border-b border-[color:var(--t-row-line)] px-3.5 py-2.5 text-sm last:border-b-0"><details>
                  <summary className="cursor-pointer"><b>{p.name}</b> <span className={muted}>· {p.done} done{p.due > 0 && `, ${Math.round((p.ontime / p.due) * 100)}% on time`}{p.open > 0 && ` · ${p.open} open`}</span></summary>
                  <ul className="mt-1.5 grid gap-1 pl-4 text-[13px]">{p.tasks.map((t) => <li key={t.n} className="break-words"><span className={`font-mono text-xs ${muted}`}>{tsk(t.n)}</span> {t.title} <span className={`text-xs ${muted}`}>· {t.board}, {t.on}</span></li>)}{!p.tasks.length && <li className={muted}>Nothing finished yet.</li>}</ul>
                </details></li>
              ))}
              {!data.people.length && <li className={`p-4 text-sm ${muted}`}>Nobody was on a task that season.</li>}
            </ul></section>
        </div>
      )}
    </TaskPage>
  );
}
