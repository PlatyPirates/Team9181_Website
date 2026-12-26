"use client";
// How a board has gone so far: open tasks day by day, and every task as a spreadsheet.
import Link from "next/link";
import { useCallback, useState, type KeyboardEvent, type PointerEvent } from "react";
import { downloadCsv } from "@/lib/inventory-client";
import { linkText, tsk, type Board, type LinkItem } from "@/lib/tasks";
import { errMsg, rpc, useList } from "@/lib/tasks-client";
import { btnGhost, ErrorLine, Loading, Sheet } from "./bits";
import { useTasks } from "./shell";

interface Day { d: string; open: number; done: number }
interface Row { n: number; title: string; board: string; group: string | null; part_of: number | null; status: string; priority: string; size: string | null; who: string | null; labels: string | null; start: string | null; due: string | null; added: string; finished: string | null; waiting: string | null; body: string; extra: Record<string, unknown> }
/** A spreadsheet runs a cell that starts with one of these, so it's kept as text. */
export const plain = (v: unknown) => { const s = v == null ? "" : String(v); return /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s; };
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export function ProgressSheet({ b, onClose }: { b: Board; onClose: () => void }) {
  const { uid, boot, version } = useTasks();
  const { data, error } = useList<Day[] | null>(uid, `burn:${b.id}`, useCallback(() => rpc("tsk_burndown", { p_board: b.id }), [b.id]), version);
  const [table, setTable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const last = data?.at(-1), week = data?.at(-8);
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      const rows = await rpc<Row[]>("tsk_export", { p_board: b.id });
      const cell = (v: unknown) => (Array.isArray(v) ? (v as LinkItem[]).map((l) => (l.text ? `${linkText(l)}: ${l.url}` : l.url)).join("; ") : v === true ? "Yes" : v);
      downloadCsv(`${b.slug}.csv`, [["Task", "Title", "Board", "Group", "Subtask of", "Status", "Assignees", "Priority", "Task size", "Labels", "Start", "Due", "Added", "Finished", "Waiting on", "Description", "Notes", "Links", ...b.columns.map((c) => plain(c.name))],
        ...rows.map((r) => [tsk(r.n), r.title, r.board, r.group, r.part_of && tsk(r.part_of), r.status, r.who, r.priority, r.size, r.labels, r.start, r.due, r.added, r.finished, r.waiting, r.body, r.extra.notes, cell(r.extra.links), ...b.columns.map((c) => cell(r.extra[c.id]))].map(plain))]);
    } catch (e) { setErr(errMsg(e)); }
    setBusy(false);
  };
  return (
    <Sheet title={`${b.name} progress`} onClose={onClose}>
      {error && <ErrorLine>{error}</ErrorLine>}
      {!data ? !error && <Loading /> : data.length < 2 ? <p className="text-sm">The chart starts once the board has had tasks for a day.</p> : (
        <>
          <p className="text-sm"><b>{last!.open} open</b>, {last!.done} done.{week && ` A week ago it was ${week.open} open.`}</p>
          <h3 className="mb-1 mt-4 font-body text-[13px] font-semibold">Open tasks each day</h3>
          {table ? (
            <div className="max-h-64 overflow-y-auto"><table className="w-full text-sm"><thead><tr><th className="text-left">Day</th><th className="text-right">Open</th><th className="text-right">Done</th></tr></thead><tbody>{[...data].reverse().map((x) => <tr key={x.d}><td>{day(x.d)}</td><td className="text-right tabular-nums">{x.open}</td><td className="text-right tabular-nums">{x.done}</td></tr>)}</tbody></table></div>
          ) : <Burndown days={data} color={b.color} />}
          <button type="button" onClick={() => setTable((v) => !v)} className="mt-1 text-xs font-semibold text-[color:var(--p-accent)] hover:underline">{table ? "Show the chart" : "Show as a table"}</button>
        </>
      )}
      <div className="mt-5 flex flex-wrap gap-2">
        {(b.manages || boot.staff) && <button type="button" onClick={save} disabled={busy} className={btnGhost}>{busy ? "Getting it…" : "Download all tasks (CSV)"}</button>}
        <Link href={`/tv?b=${b.slug}`} target="_blank" className={btnGhost}>Open TV view</Link>
      </div>
      <ErrorLine>{err}</ErrorLine>
    </Sheet>
  );
}

const W = 440, H = 190, L = 30, R = 12, T = 10, B = 24;
function Burndown({ days, color }: { days: Day[]; color: string }) {
  const [at, setAt] = useState<number | null>(null);
  const top = Math.max(4, ...days.map((d) => d.open));
  const step = Math.max(1, Math.ceil(top / 4)), max = Math.ceil(top / step) * step;
  const x = (i: number) => L + (i / (days.length - 1)) * (W - L - R), y = (n: number) => T + (1 - n / max) * (H - T - B);
  const line = days.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(d.open).toFixed(1)}`).join("");
  const near = (e: PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(days.length - 1, Math.round((((e.clientX - r.left) / r.width) * W - L) / (W - L - R) * (days.length - 1))))); };
  const key = (e: KeyboardEvent) => { const d = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0; if (d) { e.preventDefault(); setAt((i) => Math.max(0, Math.min(days.length - 1, (i ?? days.length - 1) + d))); } };
  const hit = at === null ? null : days[at];
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" tabIndex={0} aria-label={`Open tasks from ${day(days[0]!.d)} to ${day(days.at(-1)!.d)}: ${days[0]!.open} then, ${days.at(-1)!.open} now. Arrow keys read each day.`}
        onPointerMove={near} onPointerDown={near} onPointerLeave={() => setAt(null)} onKeyDown={key} onBlur={() => setAt(null)} className="block w-full touch-pan-y text-[color:var(--t-muted)]">
        {Array.from({ length: max / step + 1 }, (_, i) => i * step).map((n) => <g key={n}><line x1={L} x2={W - R} y1={y(n)} y2={y(n)} stroke="currentColor" strokeOpacity={n ? 0.18 : 0.5} /><text x={L - 6} y={y(n) + 4} textAnchor="end" fontSize="11" fill="currentColor">{n}</text></g>)}
        <text x={L} y={H - 6} fontSize="11" fill="currentColor">{day(days[0]!.d)}</text><text x={W - R} y={H - 6} fontSize="11" textAnchor="end" fill="currentColor">Today</text>
        <path d={`${line}L${x(days.length - 1)} ${y(0)}L${L} ${y(0)}Z`} fill={color} opacity={0.12} />
        <path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" className="[[data-portal-theme=dark]_&]:brightness-150" />
        {hit && <><line x1={x(at!)} x2={x(at!)} y1={T} y2={H - B} stroke="currentColor" strokeOpacity={0.6} /><circle cx={x(at!)} cy={y(hit.open)} r={4.5} fill={color} stroke="var(--p-surface)" strokeWidth={2} /></>}
      </svg>
      {hit && <div role="status" className="pointer-events-none absolute top-0 rounded-lg border border-[color:var(--t-line)] bg-[color:var(--p-surface)] px-2.5 py-1.5 text-xs shadow" style={at! > days.length / 2 ? { right: `${100 - (x(at!) / W) * 100 + 2}%` } : { left: `${(x(at!) / W) * 100 + 2}%` }}><b className="text-sm">{hit.open} open</b><span className="block">{hit.done} done</span><span className="block text-[color:var(--t-muted)]">{day(hit.d)}</span></div>}
    </div>
  );
}
