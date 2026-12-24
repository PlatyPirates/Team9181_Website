"use client";
// Templates: one task to reuse, or a whole season's starting tasks for every sub-team.
import { useState } from "react";
import { SUBTEAMS } from "@/lib/profile";
import { addDays, PRIORITIES, todayCT, type Priority, type Template, type TemplateTask } from "@/lib/tasks";
import { rpc, useList } from "@/lib/tasks-client";
import { bigBtn, box, btnCta, btnGhost, btnSmall, inputCls, lbl, Loading, Sheet, solidBtn, toast } from "./bits";
import { HoldConfirm } from "./hold";
import { AdminNav, ErrorBox, TaskPage, useTasks } from "./shell";

const loadTemplates = () => rpc<Template[] | null>("tsk_template_list");
export function useTemplates() {
  const { uid, version } = useTasks();
  return useList<Template[] | null>(uid, "templates", loadTemplates, version);
}
const quiet = "text-[color:var(--t-muted)]";
type Season = Extract<Template, { kind: "season" }>;
type One = Extract<Template, { kind: "task" }>;
const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export default function Templates() {
  const { boot, board, can, run } = useTasks();
  const { data, error } = useTemplates();
  const [edit, setEdit] = useState<One | "new" | null>(null);
  const [season, setSeason] = useState<Season | "new" | null>(null);
  const [use, setUse] = useState<Season | null>(null);
  const [from, setFrom] = useState(false);
  const [gone, setGone] = useState<Template | null>(null);
  const runsAny = can("boards") || boot.boards.some((b) => b.manages);
  if (!runsAny) return <TaskPage title="Templates"><ErrorBox>Only people who run a board can use templates.</ErrorBox></TaskPage>;
  const ones = (data ?? []).filter((x): x is One => x.kind === "task"), seasons = (data ?? []).filter((x): x is Season => x.kind === "season");
  const buttons = (t: Template, onEdit: () => void) => t.edits && <>
    <button type="button" onClick={onEdit} aria-label={`Edit ${t.name}`} className={btnSmall}>Edit</button>
    <button type="button" onClick={() => setGone(t)} aria-label={`Delete ${t.name}`} className={btnSmall}>×</button></>;
  const row = "flex flex-wrap items-center gap-2 border-b border-[color:var(--t-row-line)] px-3.5 py-3 text-sm last:border-b-0";
  return (
    <TaskPage title="Templates" sub="Save tasks you make again and again. Pick one under + New task." actions={<AdminNav />}>
      {error && <ErrorBox>{error}</ErrorBox>}
      {!data ? !error && <Loading /> : (
        <div className="grid max-w-3xl gap-7">
          {can("boards") && (
            <section aria-label="Season templates">
              <div className="mb-2 flex flex-wrap items-center gap-2"><h2 className={`!m-0 mr-auto font-body ${lbl}`}>Season templates</h2>
                <button type="button" onClick={() => setFrom(true)} className={btnGhost}>Save a board as one…</button><button type="button" onClick={() => setSeason("new")} className={btnGhost}>+ New</button></div>
              <ul className={box}>
                {seasons.map((t) => (
                  <li key={t.id} className={row}><span className="min-w-0 flex-1 basis-48"><b className="break-words">{t.name}</b><span className={`block text-xs ${quiet}`}>{plural(t.payload.tasks.length, "task")} for {Array.from(new Set(t.payload.tasks.map((x) => x.board).filter(Boolean))).join(", ") || "no sub-team yet"}</span></span>
                    <button type="button" onClick={() => setUse(t)} aria-label={`Use ${t.name}`} className={solidBtn}>Use…</button>{buttons(t, () => setSeason(t))}</li>
                ))}
                {!seasons.length && <li className={`p-4 text-sm ${quiet}`}>None yet. A season template puts the usual starting tasks on every sub-team&apos;s board at once.</li>}
              </ul>
            </section>
          )}
          <section aria-label="Task templates">
            <div className="mb-2 flex items-center gap-2"><h2 className={`!m-0 mr-auto font-body ${lbl}`}>Task templates</h2><button type="button" onClick={() => setEdit("new")} className={btnGhost}>+ New</button></div>
            <ul className={box}>
              {ones.map((t) => (
                <li key={t.id} className={row}><span className="min-w-0 flex-1 basis-48"><b className="break-words">{t.name}</b><span className={`block text-xs ${quiet}`}>{[t.board ? board(t.board)?.name ?? "One board" : "Every board", t.payload.steps?.length && plural(t.payload.steps.length, "step"), t.payload.subs?.length && plural(t.payload.subs.length, "subtask")].filter(Boolean).join(" · ")}</span></span>{buttons(t, () => setEdit(t))}</li>
              ))}
              {!ones.length && <li className={`p-4 text-sm ${quiet}`}>None yet. Open a task and choose Save as template, or make one here.</li>}
            </ul>
          </section>
        </div>
      )}
      {edit && <OneSheet t={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} />}
      {season && <SeasonSheet t={season === "new" ? undefined : season} onClose={() => setSeason(null)} />}
      {use && <UseSheet t={use} onClose={() => setUse(null)} />}
      {from && <FromBoard seasons={seasons} onClose={() => setFrom(false)} />}
      {gone && <HoldConfirm title={`Delete the ${gone.name} template?`} onConfirm={async () => { setGone(null); await run("tsk_delete_template", { p_id: gone.id }, "Template deleted."); }} onCancel={() => setGone(null)}>Tasks already made from it stay. This can&apos;t be undone.</HoldConfirm>}
    </TaskPage>
  );
}

function OneSheet({ t, onClose }: { t?: One; onClose: () => void }) {
  const { boot, can, run } = useTasks();
  const p = t?.payload;
  const mine = boot.boards.filter((b) => b.manages && !b.archived);
  const [name, setName] = useState(t?.name ?? "");
  const [bid, setBid] = useState(t ? t.board ?? "" : can("boards") ? "" : mine[0]?.id ?? "");
  const [title, setTitle] = useState(p?.title ?? "");
  const [body, setBody] = useState(p?.body ?? "");
  const [steps, setSteps] = useState((p?.steps ?? []).join("\n"));
  const [pri, setPri] = useState<Priority>(p?.priority ?? "normal");
  const save = async () => {
    const payload: TemplateTask = { ...p, title: title.trim() || name.trim(), body, steps: lines(steps), priority: pri };
    if ((await run("tsk_save_template", { p: { id: t?.id ?? "", kind: "task", board: bid, name, payload } }, "Saved.")) !== undefined) onClose();
  };
  return (
    <Sheet title={t ? "Edit template" : "New task template"} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="grid gap-4 text-sm">
        <label className="grid gap-1.5"><span className={lbl}>Template name</span><input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} placeholder="e.g. Machine a part" className={inputCls} /></label>
        <label className="grid gap-1.5"><span className={lbl}>Offered on</span><select value={bid} onChange={(e) => setBid(e.target.value)} className={inputCls}>{can("boards") && <option value="">Every board</option>}{mine.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label className="grid gap-1.5"><span className={lbl}>Task title</span><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} placeholder={name || "Same as the name"} className={inputCls} /></label>
        <label className="grid gap-1.5"><span className={lbl}>Checklist, one step per line</span><textarea value={steps} onChange={(e) => setSteps(e.target.value)} rows={5} className={inputCls} /></label>
        <label className="grid gap-1.5"><span className={lbl}>Description</span><textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} maxLength={8000} className={inputCls} /></label>
        <label className="grid gap-1.5"><span className={lbl}>Priority</span><select value={pri} onChange={(e) => setPri(e.target.value as Priority)} className={inputCls}>{PRIORITIES.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select></label>
        {!!p?.subs?.length && <p className={quiet}>It also has {plural(p.subs.length, "subtask")}. To change those, add a task from this template, edit it, and save that as a template.</p>}
        <button className={`${btnCta} ${bigBtn}`}>Save</button>
      </form>
    </Sheet>
  );
}

function SeasonSheet({ t, onClose }: { t?: Season; onClose: () => void }) {
  const { run } = useTasks();
  const [name, setName] = useState(t?.name ?? "");
  const [rows, setRows] = useState<(TemplateTask & { key: number })[]>(() => (t?.payload.tasks ?? [{ title: "", board: SUBTEAMS[0] }]).map((x, key) => ({ ...x, key })));
  const [next, setNext] = useState(rows.length);
  const put = (key: number, p: Partial<TemplateTask>) => setRows((l) => l.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const add = (board: string) => { setRows((l) => [...l, { title: "", board, group: l.findLast((x) => x.board === board)?.group, key: next }]); setNext((n) => n + 1); };
  const save = async () => {
    const tasks = rows.filter((x) => x.title.trim()).map((x) => ({ ...x, key: undefined }));
    if ((await run("tsk_save_template", { p: { id: t?.id ?? "", kind: "season", board: "", name, payload: { tasks } } }, "Saved.")) !== undefined) onClose();
  };
  return (
    <Sheet title={t ? "Edit season template" : "New season template"} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="grid gap-4 text-sm">
        <label className="grid gap-1.5"><span className={lbl}>Name</span><input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} placeholder="e.g. Kickoff tasks" className={inputCls} /></label>
        <p className={quiet}>“Due” is how many days after the start date you pick when you use it. Leave it empty for no due date.</p>
        {SUBTEAMS.map((s) => (
          <fieldset key={s} className="grid gap-2"><legend className={`${lbl} mb-1.5`}>{s}</legend>
            {rows.filter((x) => x.board === s).map((x) => (
              <div key={x.key} className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[color:var(--t-line)] p-2">
                <input value={x.title} onChange={(e) => put(x.key, { title: e.target.value })} maxLength={160} placeholder="Task" aria-label={`${s} task`} className={`${inputCls} basis-full`} />
                <input value={x.group ?? ""} onChange={(e) => put(x.key, { group: e.target.value || undefined })} maxLength={60} placeholder="Group" aria-label="Group" className={`${inputCls} !w-0 min-w-24 flex-1`} />
                <label className="flex items-center gap-1.5">Due <input type="number" min={0} max={400} value={x.due ?? ""} onChange={(e) => put(x.key, { due: e.target.value === "" ? undefined : Number(e.target.value) })} aria-label="Days after the start" className={`${inputCls} !w-20`} /></label>
                <button type="button" onClick={() => setRows((l) => l.filter((y) => y.key !== x.key))} aria-label={`Take out ${x.title || "this task"}`} className={btnSmall}>×</button>
                {(!!x.steps?.length || !!x.subs?.length) && <span className={`basis-full text-xs ${quiet}`}>{[x.steps?.length && plural(x.steps.length, "step"), x.subs?.length && plural(x.subs.length, "subtask")].filter(Boolean).join(" · ")} come with it</span>}
              </div>
            ))}
            <button type="button" onClick={() => add(s)} aria-label={`Add a ${s} task`} className={`${btnSmall} justify-self-start`}>+ Task</button>
          </fieldset>
        ))}
        <button className={`${btnCta} ${bigBtn}`}>Save</button>
      </form>
    </Sheet>
  );
}

function UseSheet({ t, onClose }: { t: Season; onClose: () => void }) {
  const { run } = useTasks();
  const [start, setStart] = useState(todayCT());
  const [off, setOff] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const tasks = t.payload.tasks, n = tasks.length - off.length;
  const go = async () => {
    setBusy(true);
    const r = await run<{ made: number; had: number; lost: string[] }>("tsk_use_season", { p_template: t.id, p_start: start, p_only: tasks.map((_, i) => i).filter((i) => !off.includes(i)) });
    setBusy(false);
    if (!r) return;
    toast({ text: [`Added ${plural(r.made, "task")}.`, r.had && `${plural(r.had, "task")} already on the boards.`, r.lost.length && `No board you run for ${r.lost.join(", ")}.`].filter(Boolean).join(" "), bad: !!r.lost.length });
    onClose();
  };
  const day = (d: number) => new Date(`${addDays(start, d)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return (
    <Sheet title={`Use ${t.name}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); go(); }} className="grid gap-4 text-sm">
        <label className="grid gap-1.5"><span className={lbl}>Start date, like kickoff day</span><input type="date" value={start} onChange={(e) => setStart(e.target.value)} required className={inputCls} /></label>
        <ul className="max-h-[45vh] overflow-y-auto">{tasks.map((x, i) => (
          <li key={i}><label className="flex min-h-10 items-center gap-2.5"><input type="checkbox" checked={!off.includes(i)} onChange={() => setOff((l) => (l.includes(i) ? l.filter((y) => y !== i) : [...l, i]))} className="size-5 shrink-0 accent-[#15803d]" />
            <span className="min-w-0 flex-1 break-words">{x.title}<span className={`block text-xs ${quiet}`}>{[x.board, x.group, x.due !== undefined && start && `due ${day(x.due)}`].filter(Boolean).join(" · ")}</span></span></label></li>
        ))}</ul>
        <p className={quiet}>They go on this season&apos;s sub-team boards. A task that&apos;s already there is skipped.</p>
        <button disabled={busy || !n} className={`${btnCta} ${bigBtn}`}>{busy ? "Adding…" : `Add ${plural(n, "task")}`}</button>
      </form>
    </Sheet>
  );
}

function FromBoard({ seasons, onClose }: { seasons: Season[]; onClose: () => void }) {
  const { boot, run } = useTasks();
  const boards = boot.boards.filter((b) => b.kind === "subteam");
  const [bid, setBid] = useState(boards[0]?.id ?? "");
  const [into, setInto] = useState("");
  const [name, setName] = useState("");
  const [start, setStart] = useState(todayCT());
  const sub = boards.find((b) => b.id === bid)?.subteam;
  const save = async () => { if ((await run("tsk_season_from_board", { p_board: bid, p_start: start, p_name: name, p_into: into || null }, "Template saved.")) !== undefined) onClose(); };
  return (
    <Sheet title="Save a board as a season template" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="grid gap-4 text-sm">
        <label className="grid gap-1.5"><span className={lbl}>Board</span><select value={bid} onChange={(e) => setBid(e.target.value)} className={inputCls}>{boards.map((b) => <option key={b.id} value={b.id}>{b.name} · {b.season}{b.archived ? " (archived)" : ""}</option>)}</select></label>
        <label className="grid gap-1.5"><span className={lbl}>That season&apos;s kickoff</span><input type="date" required value={start} onChange={(e) => setStart(e.target.value)} className={inputCls} /><span className={quiet}>Due dates are kept as days after this.</span></label>
        <label className="grid gap-1.5"><span className={lbl}>Save into</span><select value={into} onChange={(e) => setInto(e.target.value)} className={inputCls}><option value="">A new template</option>{seasons.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        {into ? <p className={quiet}>Replaces the {sub} tasks in it. Other sub-teams&apos; tasks stay.</p> : <label className="grid gap-1.5"><span className={lbl}>Name</span><input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} className={inputCls} /></label>}
        <button className={`${btnCta} ${bigBtn}`}>Save template</button>
      </form>
    </Sheet>
  );
}
