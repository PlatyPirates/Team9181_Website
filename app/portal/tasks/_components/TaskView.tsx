"use client";
// One task: the panel beside a board on wider screens, or its own page (/portal/tasks/t/152).
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { removeFile } from "../actions";
import { boardHref, canMove, firstOf, LINKS, mentionsIn, NOTES, PRIORITIES, SIZES, subState, taskHref, tickTo, todayCT, tsk, waited, type Attachment, type Card, type Comment, type Priority, type Status, type Step, type TaskDetail } from "@/lib/tasks";
import { rpc, useList } from "@/lib/tasks-client";
import { uploadFile, viewUrls } from "@/lib/files-client";
import { blockerText, btnGhost, btnSmall, DueText, Face, inputCls, LabelChip, lbl, Loading, panelClick, PeoplePicker, PriorityChip, redText, Sheet, short, SizeChip, solidBtn, StatusChip, SubBar, tint, toast } from "./bits";
import { HoldConfirm } from "./hold";
import { ExtraField } from "./extras";
import { PatchContext, useUntick } from "./fields";
import { ProjectChip, ProjectPicker, useProjects } from "./Project";
import { HelpButtons } from "./Stuck";
import { AddRow, ColsProvider, TaskRow } from "./TaskRow";
import { Commits, MoreRows } from "./TaskMore";
import { BlockSheet, DeleteTask, HelpSheet, MoveSheet } from "./sheets";
import { ErrorBox, TaskPage, useTasks } from "./shell";

const MAX_FILE = 25 * 1024 * 1024;
const big = "flex min-h-12 items-center justify-center rounded-xl px-3 text-center text-[15px] font-bold md:min-h-9 md:px-3.5 md:text-[13px]";
const soft = "border border-[color:var(--t-band-line)] text-[color:var(--p-accent)]";

export default function TaskView({ n, panel, onClose, onOpen }: { n: number; panel?: boolean; onClose?: () => void; onOpen?: (n: number) => void }) {
  const { uid, version } = useTasks();
  const list = useList<TaskDetail | null>(uid, `t:${n}`, () => rpc("tsk_task", { p_number: n }), version);
  const { data: t, error, fresh } = list;
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!panel) return;
    ref.current?.focus({ preventScroll: true });
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("[role=dialog],[role=alertdialog]") && !(e.target as HTMLElement).closest("input,textarea,select")) onClose?.(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [panel, onClose]);

  const { set } = list;
  const patch = useMemo(() => (id: string, p: Partial<Card>) => set((d) => d && { ...(d.id === id ? { ...d, ...p } : d), subtasks: d.subtasks.map((x) => (x.id === id ? { ...x, ...p } : x)) }), [set]);
  const body = t ? <PatchContext.Provider value={patch}><Detail t={t} panel={panel} onClose={onClose} onOpen={onOpen} set={set} error={error} /></PatchContext.Provider>
    : error ? <ErrorBox>{error}</ErrorBox> : fresh ? <ErrorBox>{tsk(n)} is gone, or it&apos;s on a board you can&apos;t see.</ErrorBox> : <Loading />;
  if (panel) {
    return (
      <aside ref={ref} tabIndex={-1} aria-label={tsk(n)} className="portal-surface fixed inset-y-0 right-0 z-40 w-full max-w-[520px] overflow-y-auto border-l border-[color:var(--t-line)] bg-[color:var(--p-surface)] px-6 py-5 text-[color:var(--p-text)] shadow-[-8px_0_24px_rgba(63,15,26,0.12)] outline-none xl:sticky xl:top-[61px] xl:z-10 xl:h-[calc(100vh-61px)]">
        {!t && <div className="mb-3 flex justify-end"><button type="button" onClick={onClose} aria-label="Close" className="px-2 text-lg">✕</button></div>}
        {body}
      </aside>
    );
  }
  return (
    <TaskPage>
      <div className="portal-surface mx-auto max-w-[760px] text-[color:var(--p-text)] max-md:-mx-1 max-md:rounded-[14px] max-md:border max-md:border-[color:var(--t-line)] max-md:bg-[color:var(--p-surface)] max-md:p-4 md:rounded-[14px] md:border md:border-[color:var(--t-line)] md:bg-[color:var(--p-surface)] md:px-6 md:py-5">{body}</div>
    </TaskPage>
  );
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <><dt className={`${lbl} pt-1`}>{label}</dt><dd className="flex min-w-0 flex-wrap items-center gap-2">{children}</dd></>
);
const small = "rounded-lg border border-[color:var(--t-band-line)] bg-transparent px-2 py-1 text-[13px]";
const linkBtn = "text-xs font-semibold text-[color:var(--p-accent)] hover:underline";

function Detail({ t, panel, onClose, onOpen, set, error }: { t: TaskDetail; panel?: boolean; onClose?: () => void; onOpen?: (n: number) => void; set: (f: (d: TaskDetail | null) => TaskDetail | null) => void; error: string | null }) {
  const { boot, uid, can, board, status, person, run } = useTasks();
  const router = useRouter();
  const untick = useUntick();
  const [sheet, setSheet] = useState<{ what: "move" | "block" | "help" | "people" | "edit" | "delete" | "project"; status?: string } | null>(null);
  const [showLog, setShowLog] = useState(false);
  const b = board(t.board);
  const viaGroup = b?.groups.find((g) => g.id === t.group)?.projects ?? [];
  const projects = useProjects(Array.from(new Set([...viaGroup, ...(t.projects ?? [])])));
  const s = status(t.status);
  if (!b || !s) return <Loading />;
  const runs = b.manages || t.runs;
  const edits = !b.archived && (runs || (t.created_by === uid && s.kind === "idea"));
  const mine = t.who.includes(uid) || (t.runs && !t.lead);
  const heads = b.manages || t.lead;
  const mayLink = !b.archived && !t.parent && boot.boards.some((p) => p.kind === "project" && p.id !== b.id && !p.archived && (p.manages || b.manages));
  const reviewed = b.review && !t.parent;
  const openSubs = t.subtasks.filter((x) => !x.closed_at).length;
  const go = (n: number) => (onOpen ? onOpen(n) : router.push(taskHref(n)));
  const close = () => setSheet(null);
  const update = (p: Record<string, unknown>, ok?: string) => run("tsk_update", { p_task: t.id, p }, ok);
  const move = (to: Status, ok?: string) => {
    if (to.kind === "done" && openSubs) { toast({ text: `Finish ${openSubs === 1 ? "the open subtask" : `the ${openSubs} open subtasks`} first.`, bad: true }); return Promise.resolve(undefined); }
    set((d) => d && { ...d, status: to.id });
    return run("tsk_move", { p_task: t.id, p_status: to.id }, ok ?? `Moved to ${to.name}.`);
  };
  const may = (k: Status["kind"]) => { const x = firstOf(boot.statuses, k); return x && x.id !== s.id && canMove(boot, b, t, x) ? x : null; };

  // The one thing that usually comes next, first; the rest are under Status.
  const next: { label: string; go: () => void }[] = [];
  if (!b.archived) {
    if (!t.who.length && s.kind === "ready" && (can("self_assign") || heads)) next.push({ label: "I'll take it", go: () => run("tsk_assign", { p_task: t.id, p_member: uid, p_on: true }, `${tsk(t.n)} is yours.`) });
    const [ready, active, review, done] = [may("ready"), may("active"), may("review"), may("done")];
    if (s.kind === "idea" && ready) next.push({ label: "Accept it", go: () => move(ready) });
    if (s.kind === "ready" && active && mine) next.push({ label: "Start", go: () => move(active) });
    if (s.kind === "active" && reviewed && review) next.push({ label: "Send for review", go: () => move(review, "Sent for a check.") });
    else if (s.kind === "active" && done) next.push({ label: "Mark done", go: () => move(done, "Done.") });
    if (s.kind === "review" && done) next.push({ label: "Looks good, close it", go: () => move(done, "Done.") });
    if (s.kind === "review" && active) next.push({ label: "Send back", go: () => move(active, "Sent back.") });
    const back = tickTo(boot, b, t);
    if (back?.back) next.push({ label: s.kind === "done" ? "Reopen" : "Take it back", go: () => untick(t, back.s) });
  }
  const blockedStatus = may("blocked");
  const canHelp = !t.closed_at && !t.help && s.kind !== "idea" && t.works && !b.archived;
  const buttons = (
    <div className="my-4 grid grid-cols-2 gap-2 empty:hidden md:flex md:flex-wrap">
      {next.map((x, i) => <button key={x.label} type="button" onClick={x.go} className={`${big} ${i ? soft : "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]"}`}>{x.label}</button>)}
      {s.kind !== "done" && s.kind !== "idea" && blockedStatus && <button type="button" onClick={() => setSheet({ what: "block", status: blockedStatus.id })} className={`${big} border border-[#dc2626] ${redText}`}>Blocked…</button>}
      {canHelp && <button type="button" onClick={() => setSheet({ what: "help" })} className={`${big} border border-[#b45309] text-[color:var(--t-soon)]`}>✋ Need help</button>}
    </div>
  );
  const labels = t.labels.map((l) => l.name);
  return (
    <>
      <div className="flex items-center gap-2">
        <span className="font-mono text-xs text-[color:var(--t-muted)]">{tsk(t.n)} · <Link href={boardHref(b.slug)} className="text-inherit! no-underline hover:underline">{b.name}</Link></span>
        <span className="flex-1" />
        {edits && <button type="button" onClick={() => setSheet({ what: "edit" })} className={linkBtn}>Edit</button>}
        {panel && <><Link href={taskHref(t.n)} aria-label="Open on its own page" title="Open on its own page" className="px-1 text-[color:var(--t-muted)]! no-underline">⤢</Link>
          <button type="button" onClick={onClose} aria-label="Close" className="px-1 text-[color:var(--t-muted)]">✕</button></>}
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      {t.up && <p className="mt-1.5 text-[13px] text-[color:var(--t-muted)]">↳ Part of <Link href={taskHref(t.up.n)} onClick={panelClick(onOpen && (() => onOpen(t.up!.n)))}>{t.up.title}</Link></p>}
      <h1 className="mb-3 mt-1.5 break-words font-display text-2xl font-extrabold leading-tight text-[color:var(--t-title)]">{t.title}</h1>

      {t.help && (
        <div className="mb-3 rounded-[10px] bg-[#fef3c7] px-3 py-2.5 text-[13px] text-[#92400e]">
          <b>✋ {t.help.taker ? `${short(person(t.help.taker)?.name)} is helping` : `Needs help · asked ${waited(t.help.at)} ago`}</b>{t.help.note && <p className="mt-0.5">{t.help.note}</p>}
        </div>
      )}
      <HelpButtons c={t} />
      {t.blockers.length > 0 && (
        <ul className="mb-3 grid gap-1.5 rounded-[10px] border border-[#dc2626] px-3 py-2.5 text-[13px]">
          {t.blockers.map((x) => (
            <li key={x.id} className="flex items-center gap-2"><span className={`min-w-0 flex-1 font-semibold ${redText}`}>⛓{"\uFE0E"} {x.n ? <Link href={taskHref(x.n)} className="text-inherit!">{blockerText(x)}</Link> : blockerText(x)}</span>
              {(mine || heads) && <button type="button" onClick={() => run("tsk_unblock", { p_blocker: x.id }, "Unblocked.")} className={btnSmall}>Sorted</button>}</li>
          ))}
          {(mine || heads) && <li><button type="button" onClick={() => setSheet({ what: "block" })} className={linkBtn}>+ Waiting on something else too</button></li>}
        </ul>
      )}
      {buttons}

      <dl className="grid grid-cols-[88px_minmax(0,1fr)] gap-x-2 gap-y-2.5 text-[13px] md:grid-cols-[110px_minmax(0,1fr)]">
        <Row label="Status"><button type="button" onClick={() => setSheet({ what: "move" })} aria-label={`Status: ${s.name}. Change`} className="inline-flex min-h-8 items-center gap-1"><StatusChip s={s} /><span aria-hidden className="text-xs">▾</span></button></Row>
        {(b.groups.length > 0 || t.gname) && (
          <Row label="Group">
            {b.manages && !b.archived && !t.parent
              ? <select value={t.group ?? ""} aria-label="Group" onChange={(e) => run("tsk_place", { p_task: t.id, p_group: e.target.value || null }, "Group saved.")} className={small}><option value="">No group</option>{b.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select>
              : t.gname ? <span className="tsk-ink font-semibold" style={tint(t.gname.color)}>{t.gname.name}</span> : <span className="text-[color:var(--t-muted)]">No group</span>}
          </Row>
        )}
        {(projects.length > 0 || mayLink) && (
          <Row label="Project">{projects.map((p) => <ProjectChip key={p.id} p={p} />)}{mayLink && <button type="button" onClick={() => setSheet({ what: "project" })} className={linkBtn}>{projects.length ? "Change" : "+ link to a project"}</button>}</Row>
        )}
        <Row label="Assignees">
          {t.who.map((id, i) => (
            <span key={id} className="flex items-center gap-1.5">
              <Face id={id} size={26} />{person(id)?.name ?? "Former member"}
              {i === 0 && t.who.length > 1 && <span className="rounded-[10px] bg-[color:var(--t-chip)] px-2 py-0.5 text-[11px] font-semibold text-[color:var(--t-chip-text)]">lead</span>}
            </span>
          ))}
          {!t.who.length && <span className="text-[color:var(--t-muted)]">Nobody yet</span>}
          {runs && !b.archived ? <button type="button" onClick={() => setSheet({ what: "people" })} className={linkBtn}>+ add</button>
            : mine && !t.closed_at && <button type="button" onClick={() => run("tsk_assign", { p_task: t.id, p_member: uid, p_on: false }, "You're off this task.")} className={linkBtn}>Step off</button>}
        </Row>
        <Row label="Due">
          {edits ? <input key={t.due ?? ""} type="date" defaultValue={t.due ?? ""} aria-label="Due date" onBlur={(e) => e.target.value !== (t.due ?? "") && update({ due: e.target.value }, "Due date saved.")} className={small} /> : null}
          {t.due ? <b><DueText due={t.due} done={!!t.closed_at} /></b> : !edits && <span className="text-[color:var(--t-muted)]">No date</span>}
          {t.start && <span className="text-[color:var(--t-muted)]">· {t.start > todayCT() ? "starts" : "started"} {new Date(`${t.start}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}</span>}
        </Row>
        <Row label="Priority">
          {edits ? (
            <>
              <select value={t.priority} aria-label="Priority" onChange={(e) => update({ priority: e.target.value as Priority }, "Priority saved.")} className={small}>{PRIORITIES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</select>
              <select value={t.size ?? ""} aria-label="Task size" onChange={(e) => update({ size: e.target.value }, "Task size saved.")} className={small}><option value="">No task size</option>{SIZES.map((x) => <option key={x} value={x}>Task size {x}</option>)}</select>
            </>
          ) : <>{t.priority === "normal" ? "Normal" : <PriorityChip p={t.priority} />}<SizeChip s={t.size} /></>}
        </Row>
        {(labels.length > 0 || edits) && (
          <Row label="Labels">
            {t.labels.map((l) => edits
              ? <button key={l.id} type="button" title="Take off" aria-label={`Take off ${l.name}`} onClick={() => update({ labels: labels.filter((x) => x !== l.name) })}><LabelChip l={l} /></button>
              : <LabelChip key={l.id} l={l} />)}
            {edits && <LabelAdd key={labels.join()} options={t.board_labels.map((l) => l.name).filter((x) => !labels.includes(x))} onAdd={(x) => update({ labels: [...labels, x] })} />}
          </Row>
        )}
        {[NOTES, LINKS, ...b.columns].map((d) => (t.extra[d.id] != null || (t.works && !b.archived)) && <Row key={d.id} label={d.name}><ExtraField c={t} col={d} full /></Row>)}
        <MoreRows t={t} b={b} runs={runs} Row={Row} />
      </dl>

      {(t.body || edits) && <Description t={t} edits={edits} save={(v) => update({ body: v }, "Description saved.")} />}
      <Subtasks t={t} adds={!b.archived && !t.closed_at && t.depth < 2 && (heads || mine)} open={go} />
      <Checklist t={t} works={t.works && !b.archived} set={set} />
      {t.blocks.length > 0 && (
        <section className="mt-4"><h2 className={`mb-1.5 font-body ${lbl}`}>Blocks</h2>
          {t.blocks.map((x) => <p key={x.n} className="text-[13px]">⛓{"\uFE0E"} <Link href={taskHref(x.n)}><b>{tsk(x.n)}</b> {x.title}</Link>{x.who && <span className="text-[color:var(--t-muted)]"> · {short(person(x.who)?.name)} is waiting</span>}</p>)}</section>
      )}
      <Commits t={t} />
      <Files t={t} works={t.works && !b.archived} manages={heads} />
      <Comments t={t} manages={heads} />

      <div className="mt-6 border-t border-[color:var(--t-row-line)] pt-3 text-xs text-[color:var(--t-muted)]">
        <div className="flex flex-wrap items-center gap-3">
          <span>{t.created_by ? `Added by ${person(t.created_by)?.name ?? "a former member"}` : "Added"} {when(t.created_at)}</span>
          <button type="button" aria-expanded={showLog} onClick={() => setShowLog((v) => !v)} className={linkBtn}>{showLog ? "Hide history" : "History"}</button>
          {t.del && !b.archived && <button type="button" onClick={() => setSheet({ what: "delete" })} className={`text-xs font-semibold ${redText}`}>Delete</button>}
        </div>
        {showLog && <ul className="mt-2 grid gap-1">{t.activity.map((a, i) => <li key={i}>{when(a.at)} · {a.by ? short(person(a.by)?.name) : "Automatic"}: {a.what}</li>)}</ul>}
      </div>

      {sheet?.what === "move" && <MoveSheet c={t} onClose={close} onMove={(x) => move(x)} onBlock={(x) => setSheet({ what: "block", status: x.id })} onHelp={canHelp ? () => setSheet({ what: "help" }) : undefined} />}
      {sheet?.what === "block" && <BlockSheet c={t} status={sheet.status} onClose={close} />}
      {sheet?.what === "help" && <HelpSheet c={t} onClose={close} />}
      {sheet?.what === "people" && <PeopleSheet t={t} onClose={close} />}
      {sheet?.what === "project" && <ProjectPicker b={b} name={tsk(t.n)} task={t.id} on={t.projects ?? []} via={viaGroup} onClose={close} />}
      {sheet?.what === "edit" && <EditSheet t={t} onClose={close} />}
      {sheet?.what === "delete" && <DeleteTask c={t} onClose={close} onDone={() => { if (panel) onClose?.(); else router.push(boardHref(b.slug)); }} />}
    </>
  );
}

const when = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Chicago" });
const ago = (iso: string) => (Date.now() - Date.parse(iso) < 6 * 86400000 ? waited(iso) : when(iso));

function LabelAdd({ options, onAdd }: { options: string[]; onAdd: (x: string) => void }) {
  const [v, setV] = useState("");
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (v.trim()) onAdd(v.trim()); }}>
      <input value={v} onChange={(e) => { setV(e.target.value); if (options.includes(e.target.value)) onAdd(e.target.value); }} list="tsk-labels" maxLength={30} placeholder="+ label" aria-label="Add a label" className={`${small} w-24`} />
      <datalist id="tsk-labels">{options.map((o) => <option key={o} value={o} />)}</datalist>
    </form>
  );
}

function Subtasks({ t, adds, open }: { t: TaskDetail; adds: boolean; open: (n: number) => void }) {
  const { boot, board } = useTasks();
  const [adding, setAdding] = useState<string | null>(null);
  if (!t.subtasks.length && !adds) return null;
  const kids = (id: string) => t.subtasks.filter((x) => x.parent === id).sort((a, b) => a.rank - b.rank || a.n - b.n);
  const state = subState(t, t.subtasks, boot.statuses, todayCT());
  const rows = (parent: string, d: number): ReactNode => kids(parent).map((x) => {
    const under = kids(x.id), mayAdd = adds && !x.closed_at && t.depth + d < 1;
    return (
    <li key={x.id}>
      <TaskRow c={x} depth={d} under={under} onOpen={() => open(x.n)} onAdd={mayAdd && !under.length && adding !== x.id ? () => setAdding(x.id) : undefined} />
      <ul>{rows(x.id, d + 1)}{mayAdd && (under.length > 0 || adding === x.id) && <li><AddRow board={t.board} parent={x} depth={d + 1} autoFocus={adding === x.id} onClose={() => setAdding(null)} /></li>}</ul>
    </li>
    );
  });
  const done = t.subtasks.filter((x) => x.closed_at).length;
  return (
    <section className="mt-4">
      <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className={`!m-0 font-body ${lbl}`}>Subtasks{t.subtasks.length > 0 && ` · ${done} of ${t.subtasks.length}`}</h2>
        {t.subtasks.length > 0 && <SubBar done={done} total={t.subtasks.length} />}
        {state && <span className="tsk-tint rounded-[10px] px-2 py-0.5 text-[11px] font-bold" style={tint(state.color)} title={state.why}>{state.label}</span>}
      </div>
      <ColsProvider b={board(t.board)!}><div className="@container rounded-[10px] border border-[color:var(--t-line)] [&_li:last-child>form]:border-b-0"><ul>{rows(t.id, 0)}</ul>{adds && <AddRow board={t.board} parent={t} />}</div></ColsProvider>
    </section>
  );
}

/** Plain text with web links made clickable. */
function Linked({ text }: { text: string }) {
  return <>{text.split(/(https?:\/\/[^\s<>"]+)/g).map((x, i) => (i % 2 ? <a key={i} href={x} target="_blank" rel="noopener noreferrer" className="break-all">{x}</a> : x))}</>;
}

function Description({ t, edits, save }: { t: TaskDetail; edits: boolean; save: (v: string) => Promise<unknown> }) {
  const [v, setV] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (v !== null) {
    return (
      <form className="mt-4 grid gap-2" onSubmit={async (e) => { e.preventDefault(); setBusy(true); const ok = await save(v); setBusy(false); if (ok !== undefined) setV(null); }}>
        <textarea autoFocus value={v} onChange={(e) => setV(e.target.value)} rows={6} maxLength={10000} aria-label="Description" className={`${inputCls} text-[13.5px]`} />
        <div className="flex gap-2"><button disabled={busy} className={solidBtn}>{busy ? "Saving…" : "Save"}</button><button type="button" onClick={() => setV(null)} className={btnGhost}>Cancel</button></div>
      </form>
    );
  }
  if (!t.body) return <button type="button" onClick={() => setV("")} className={`mt-4 ${linkBtn}`}>+ Add a description</button>;
  return (
    <div className="mt-4 rounded-[10px] bg-[color:var(--t-note)] px-3.5 py-3 text-[13.5px] leading-normal">
      <p className="whitespace-pre-wrap break-words"><Linked text={t.body} /></p>
      {edits && <button type="button" onClick={() => setV(t.body)} className={`mt-1 ${linkBtn}`}>Edit</button>}
    </div>
  );
}

function Checklist({ t, works, set }: { t: TaskDetail; works: boolean; set: (f: (d: TaskDetail | null) => TaskDetail | null) => void }) {
  const { run } = useTasks();
  const [text, setText] = useState("");
  const [gone, setGone] = useState<TaskDetail["checklist"][number] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  if (!t.checklist.length && !works) return null;
  const done = t.checklist.filter((x) => x.done).length;
  const change = (f: (l: Step[]) => Step[]) => set((d) => d && { ...d, checklist: f(d.checklist) });
  const tick = (x: Step) => { change((l) => l.map((y) => (y.id === x.id ? { ...y, done: !y.done } : y))); run("tsk_step", { p_step: x.id, p_done: !x.done }); };
  const add = async () => { if (text.trim() && (await run("tsk_step_add", { p_task: t.id, p_text: text })) !== undefined) setText(""); };
  return (
    <section className="mt-4">
      <h2 className={`mb-1.5 font-body ${lbl}`}>Checklist{t.checklist.length > 0 && ` · ${done} of ${t.checklist.length}`}</h2>
      <ul>
        {t.checklist.map((x) => (
          <li key={x.id} className="group flex min-h-11 items-center gap-2.5 border-b border-[color:var(--t-row-line)] text-[13.5px] md:min-h-0 md:border-b-0 md:py-0.5">
            {editing === x.id ? (
              <input autoFocus defaultValue={x.text} maxLength={300} aria-label="Step" className={`${inputCls} text-[13.5px]`}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                onBlur={(e) => { setEditing(null); const v = e.target.value.trim(); if (v && v !== x.text) { change((l) => l.map((y) => (y.id === x.id ? { ...y, text: v } : y))); run("tsk_step", { p_step: x.id, p_text: v }); } }} />
            ) : (
              <>
                <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 md:min-h-0">
                  <input type="checkbox" checked={x.done} disabled={!works} onChange={() => tick(x)} className="size-5 shrink-0 accent-[#15803d] md:size-4" />
                  <span className={`min-w-0 break-words ${x.done ? "text-[color:var(--t-muted)] line-through" : ""}`}>{x.text}</span>
                </label>
                {works && <span className="flex shrink-0 md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100">
                  <button type="button" onClick={() => setEditing(x.id)} aria-label={`Edit step: ${x.text}`} className="size-8 text-sm md:size-6">✎</button>
                  <button type="button" onClick={() => setGone(x)} aria-label={`Delete step: ${x.text}`} className="size-8 text-sm md:size-6">×</button>
                </span>}
              </>
            )}
          </li>
        ))}
      </ul>
      {works && <form onSubmit={(e) => { e.preventDefault(); add(); }} className="mt-1.5"><input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder="+ Add a step" aria-label="Add a step" className={`${inputCls} border-dashed text-[13.5px]`} /></form>}
      {gone && <HoldConfirm title="Delete this step?" onConfirm={() => { change((l) => l.filter((y) => y.id !== gone.id)); run("tsk_step", { p_step: gone.id }); setGone(null); }} onCancel={() => setGone(null)}>{gone.text}</HoldConfirm>}
    </section>
  );
}

function Files({ t, works, manages }: { t: TaskDetail; works: boolean; manages: boolean }) {
  const { uid, run, refresh } = useTasks();
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState<Attachment | null>(null);
  const key = t.attachments.map((a) => a.path).join("|");
  useEffect(() => {
    if (!key) return;
    let live = true;
    viewUrls("tasks", key.split("|")).then((u) => live && setUrls(u)).catch(() => {});
    return () => { live = false; };
  }, [key]);
  if (!t.attachments.length && !works) return null;
  const add = async (files: FileList) => {
    setBusy(true);
    for (const f of Array.from(files)) {
      if (f.size > MAX_FILE) { toast({ text: `${f.name} is over 25 MB. Put it in Drive and paste the link instead.`, bad: true }); continue; }
      const ext = (f.name.match(/\.([a-z0-9]{1,8})$/i)?.[1] ?? "bin").toLowerCase();
      const path = `tasks/${t.id}/${crypto.randomUUID()}.${ext}`;
      const { error } = await uploadFile("tasks", path, f);
      if (error) { toast({ text: `${f.name} didn't upload: ${error.message}`, bad: true }); continue; }
      await run("tsk_attach", { p_task: t.id, p_path: path, p_name: f.name, p_mime: f.type || null, p_size: f.size });
    }
    setBusy(false);
  };
  const remove = async (a: Attachment) => {
    const r = await removeFile(a.id);
    setGone(null);
    if (r.error) toast({ text: r.error, bad: true });
    refresh();
  };
  return (
    <section className="mt-4">
      <h2 className={`mb-1.5 font-body ${lbl}`}>Files</h2>
      <ul className="flex flex-wrap gap-2">
        {t.attachments.map((a) => (
          <li key={a.id} className="flex max-w-full items-center gap-2 rounded-lg border border-[color:var(--t-line)] p-1.5 text-[13px]">
            {a.mime?.startsWith("image/") && a.mime !== "image/svg+xml" && urls[a.path]
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={urls[a.path]} alt="" loading="lazy" className="size-10 rounded object-cover" /> : <span aria-hidden>📄</span>}
            <a href={urls[a.path]} target="_blank" rel="noopener noreferrer" className="min-w-0 truncate">{a.name}</a>
            {(a.by === uid || manages) && <button type="button" onClick={() => setGone(a)} aria-label={`Remove ${a.name}`} className="px-1.5">×</button>}
          </li>
        ))}
      </ul>
      {works && <label className={`${linkBtn} mt-1.5 inline-block cursor-pointer focus-within:underline`}>{busy ? "Uploading…" : "+ Add a photo or file"}<input type="file" multiple disabled={busy} className="sr-only" onChange={(e) => { if (e.target.files?.length) add(e.target.files); e.target.value = ""; }} /></label>}
      {gone && <HoldConfirm title={`Remove ${gone.name}?`} label="Hold to remove" onConfirm={() => remove(gone)} onCancel={() => setGone(null)} />}
    </section>
  );
}

function Comments({ t, manages }: { t: TaskDetail; manages: boolean }) {
  const { uid, boot, person, run } = useTasks();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const [gone, setGone] = useState<Comment | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  // "@le" at the end of what's typed offers names.
  const at = text.match(/(?:^|\s)@([\p{L}'-]{1,20}(?: [\p{L}'-]{0,20})?)$/u)?.[1]?.toLowerCase();
  const names = at ? boot.people.filter((p) => p.id !== uid && p.name.toLowerCase() !== at && (p.name.toLowerCase().startsWith(at) || p.username.toLowerCase().startsWith(at))).slice(0, 5) : [];
  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    const r = await run("tsk_comment", { p_task: t.id, p_body: text, p_mentions: mentionsIn(text, boot.people) });
    setBusy(false);
    if (r !== undefined) setText("");
  };
  return (
    <section className="mt-4">
      <h2 className={`mb-1.5 font-body ${lbl}`}>Comments</h2>
      <ul className="grid gap-3">
        {t.thread.map((c) => (
          <li key={c.id} className="flex gap-2.5 text-[13.5px]">
            {c.by && <Face id={c.by} size={28} />}
            <div className="min-w-0 flex-1">
              <b>{person(c.by)?.name ?? "Former member"}</b> <span className="text-xs text-[color:var(--t-muted)]">· {ago(c.at)}{c.edited && " · edited"}</span>
              {editing?.id === c.id ? (
                <form className="mt-1 grid gap-1.5" onSubmit={async (e) => { e.preventDefault(); if ((await run("tsk_comment_edit", { p_comment: c.id, p_body: editing.body })) !== undefined) setEditing(null); }}>
                  <textarea autoFocus value={editing.body} onChange={(e) => setEditing({ id: c.id, body: e.target.value })} rows={3} aria-label="Edit comment" className={`${inputCls} text-[13.5px]`} />
                  <div className="flex gap-2"><button className={btnSmall}>Save</button><button type="button" onClick={() => setEditing(null)} className={btnSmall}>Cancel</button></div>
                </form>
              ) : <p className="whitespace-pre-wrap break-words"><Linked text={c.body} /></p>}
              {editing?.id !== c.id && (c.by === uid || manages) && (
                <div className="flex gap-3">{c.by === uid && <button type="button" onClick={() => setEditing({ id: c.id, body: c.body })} className={linkBtn}>Edit</button>}<button type="button" onClick={() => setGone(c)} className={linkBtn}>Delete</button></div>
              )}
            </div>
          </li>
        ))}
      </ul>
      <form onSubmit={(e) => { e.preventDefault(); send(); }} className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 mt-3 bg-[color:var(--p-surface)] py-2 md:static md:z-auto md:p-0">
        {names.length > 0 && (
          <div className="mb-1.5 flex flex-wrap gap-1.5">{names.map((p) => <button key={p.id} type="button" className={btnSmall} onClick={() => { setText((v) => `${v.slice(0, v.length - at!.length)}${p.name} `); box.current?.focus(); }}>@{p.name}</button>)}</div>
        )}
        <div className="flex items-end gap-2">
          <textarea ref={box} value={text} onChange={(e) => setText(e.target.value)} rows={text.includes("\n") || text.length > 60 ? 3 : 1} maxLength={4000} placeholder="Write a comment… @mention someone" aria-label="Write a comment" className={`${inputCls} resize-none text-[13.5px] max-md:text-base`}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); } }} />
          <button disabled={busy || !text.trim()} className={`${solidBtn} min-h-11`}>Send</button>
        </div>
      </form>
      {gone && <HoldConfirm title="Delete this comment?" onConfirm={() => { run("tsk_comment_edit", { p_comment: gone.id }); setGone(null); }} onCancel={() => setGone(null)} />}
    </section>
  );
}

function PeopleSheet({ t, onClose }: { t: TaskDetail; onClose: () => void }) {
  const { boot, board, run, person } = useTasks();
  const [find, setFind] = useState("");
  const b = board(t.board);
  const people = boot.people.filter((p) => p.name.toLowerCase().includes(find.trim().toLowerCase()) && (!b?.staff_only || p.role !== "student"))
    .sort((x, y) => Number(t.who.includes(y.id)) - Number(t.who.includes(x.id)) || Number(!!b?.subteam && !!y.subteams?.includes(b.subteam)) - Number(!!b?.subteam && !!x.subteams?.includes(b.subteam)));
  return (
    <Sheet title="Who's on it?" onClose={onClose}>
      {t.who.length > 1 && (
        <label className="mb-3 grid gap-1.5 text-sm"><span className={lbl}>Lead</span>
          <select value={t.who[0]} onChange={(e) => run("tsk_assign", { p_task: t.id, p_member: e.target.value, p_on: true, p_lead: true })} className={inputCls}>{t.who.map((id) => <option key={id} value={id}>{person(id)?.name ?? "Former member"}</option>)}</select></label>
      )}
      <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find someone" aria-label="Find someone" className={inputCls} />
      <PeoplePicker people={people} picked={t.who} missing={t.missing} onToggle={(id) => run("tsk_assign", { p_task: t.id, p_member: id, p_on: !t.who.includes(id) })} />
    </Sheet>
  );
}

function EditSheet({ t, onClose }: { t: TaskDetail; onClose: () => void }) {
  const { boot, board, run } = useTasks();
  const [title, setTitle] = useState(t.title);
  const [start, setStart] = useState(t.start ?? "");
  const [bid, setBid] = useState(t.board);
  const [busy, setBusy] = useState(false);
  const boards = boot.boards.filter((b) => b.manages && !b.archived);
  const save = async () => {
    setBusy(true);
    const p = { title, start, ...(bid !== t.board ? { board: bid } : {}) };
    if ((await run("tsk_update", { p_task: t.id, p }, "Saved.")) !== undefined) onClose(); else setBusy(false);
  };
  return (
    <Sheet title={`Edit ${tsk(t.n)}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="grid gap-4 text-sm">
        <label className="grid gap-1.5"><span className={lbl}>Title</span><textarea value={title} onChange={(e) => setTitle(e.target.value.replace(/\n/g, " "))} required rows={2} maxLength={160} className={inputCls} /></label>
        <label className="grid gap-1.5"><span className={lbl}>Start date (for the timeline)</span><input type="date" value={start} onChange={(e) => setStart(e.target.value)} className={inputCls} /></label>
        {board(t.board)?.manages && <label className="grid gap-1.5"><span className={lbl}>Board</span><select value={bid} onChange={(e) => setBid(e.target.value)} className={inputCls}>{boards.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
        <button disabled={busy || !title.trim()} className={`${solidBtn} min-h-12 !text-base`}>{busy ? "Saving…" : "Save"}</button>
      </form>
    </Sheet>
  );
}
