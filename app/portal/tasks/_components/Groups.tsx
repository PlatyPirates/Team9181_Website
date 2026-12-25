"use client";
// A board as a list: a section per group, each with its progress and status, tasks and subtasks.
import Link from "next/link";
import { useState, type DragEvent, type ReactNode } from "react";
import { boardHref, COLORS, extraValue, groupState, LINKS, NOTES, todayCT, tsk, type Board, type Card, type GroupInfo } from "@/lib/tasks";
import { errMsg, readCache, rpc, writeCache } from "@/lib/tasks-client";
import { bigBtn, box, btnCta, btnGhost, btnSmall, ColorPick, inputCls, lbl, PeoplePicker, Sheet, tint, toast } from "./bits";
import { ColumnsMenu } from "./extras";
import { Choice, Pop } from "./fields";
import { HoldConfirm } from "./hold";
import { ProjectChip, ProjectPicker } from "./Project";
import { useTasks, type Subs } from "./shell";
import { AddRow, ColsProvider, RowsHead, TaskRow } from "./TaskRow";

/** Where a dragged task would land. `row` null: the end of the group. */
interface Over { group: string | null; row: string | null; how: "before" | "after" | "into" }
export interface Place { group: string | null; parent: string | null; before: string | null }

/** Remembered on this device, per person. */
function useSaved<T>(uid: string, key: string, first: T) {
  const { folds } = useTasks();
  const [v, setV] = useState<T>(() => readCache<T>(uid, key) ?? first);
  // "Expand all" and "Collapse all" change the saved copy.
  const [seen, setSeen] = useState(folds);
  if (seen !== folds) { setSeen(folds); setV(readCache<T>(uid, key) ?? first); }
  return [v, (n: T) => { setV(n); writeCache(uid, key, n); }] as const;
}
const flip = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
const dayCT = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
const count = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** `project`: these groups are linked from `b` and shown on that project, so the board itself isn't set up from here. */
export function GroupList({ b, project, cards, shown, filtered, older, selected, open, onMore, onPlace }: {
  b: Board; project?: Board; cards: Card[]; shown: Card[]; filtered: boolean; older: Record<string, number>; selected: number | null; open: (n: number) => void; onMore: (c: Card) => void; onPlace: (c: Card, to: Place) => void;
}) {
  const { uid, boot, board, person, run, version, can } = useTasks();
  const [shut, setShut] = useSaved<string[]>(uid, `shut:${b.id}`, []);
  const [subs, setSubs] = useSaved<Subs>(uid, `subs:${b.id}`, { all: false, not: [] });
  const isWide = (id: string) => subs.all !== subs.not.includes(id);
  const flipSubs = (id: string) => setSubs({ ...subs, not: flip(subs.not, id) });
  const openSubs = (id: string) => { if (!isWide(id)) flipSubs(id); };
  const [showDone, setShowDone] = useState<string[]>([]);
  const [past, setPast] = useState<{ at: number; by: Record<string, Card[]> }>({ at: version, by: {} });
  const [adding, setAdding] = useState<string | null>(null);
  const [by, setBy] = useState<{ col: string; desc: boolean } | null>(null);
  const [drag, setDrag] = useState<Card | null>(null);
  const [over, setOver] = useState<Over | null>(null);
  const [edit, setEdit] = useState<Partial<GroupInfo> | null>(null);
  const [gone, setGone] = useState<GroupInfo | null>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const today = todayCT();
  const mayAdd = !b.archived && (b.manages || can("propose"));

  const all = new Map([...Object.values(past.by).flat(), ...cards].map((c) => [c.id, c]));
  const kids = new Map<string, Card[]>();
  for (const c of all.values()) if (c.parent && all.has(c.parent)) kids.set(c.parent, [...(kids.get(c.parent) ?? []), c]);
  const depth = (c: Card): number => (c.parent && all.has(c.parent) ? 1 + depth(all.get(c.parent)!) : 0);
  const below = (c: Card): Card[] => (kids.get(c.id) ?? []).flatMap((k) => [k, ...below(k)]);
  const tall = (c: Card): number => Math.max(0, ...(kids.get(c.id) ?? []).map((k) => 1 + tall(k)));
  const inside = (c: Card, top: Card): boolean => c.id === top.id || (!!c.parent && all.has(c.parent) && inside(all.get(c.parent)!, top));
  // With a filter on, a task also shows when something under it matches.
  const hit = new Set<string>();
  for (const c of shown) for (let x: Card | undefined = c; x && !hit.has(x.id); x = x.parent ? all.get(x.parent) : undefined) hit.add(x.id);
  const visible = (c: Card) => !filtered || hit.has(c.id);

  const val: Record<string, (c: Card) => string | number> = {
    task: (c) => c.title.toLowerCase(), status: (c) => boot.statuses.findIndex((s) => s.id === c.status), who: (c) => person(c.who[0] ?? null)?.name ?? "~", due: (c) => c.due ?? "9999",
    priority: (c) => ["urgent", "high", "normal", "low"].indexOf(c.priority), size: (c) => ["S", "M", "L", "XL"].indexOf(c.size ?? "") + (c.size ? 0 : 99),
  };
  for (const d of [NOTES, LINKS, ...b.columns]) val[d.id] = (c) => extraValue(c, d);
  const order = (list: Card[]) => [...list].sort((a, z) => {
    if (by && val[by.col]) { const x = val[by.col]!(a), y = val[by.col]!(z); if (x !== y) return (x < y ? -1 : 1) * (by.desc ? -1 : 1); }
    return a.rank - z.rank || a.n - z.n;
  });
  const sibs = (c: Card) => order(c.parent && all.has(c.parent) ? kids.get(c.parent)! : cards.filter((x) => !(x.parent && all.has(x.parent)) && x.group === c.group && !(x.closed_at && dayCT(x.closed_at) < today)));

  const mayDrag = (c: Card) => !b.archived && (b.manages || c.runs);
  const mayGoIn = (c: Card, up: Card) => !inside(up, c) && depth(up) + 1 + tall(c) <= 2 && (!up.closed_at || !!c.closed_at) && (b.manages || up.runs || up.who.includes(uid));
  const leads = (id: string | null) => !!id && b.groups.some((g) => g.id === id && g.leads?.includes(uid));
  /** As a main task in that group. */
  const mayPut = (c: Card, group: string | null) => (!project || b.groups.some((g) => g.id === group)) && (b.manages || (leads(c.group) && leads(group)));
  /** Top and bottom edge of a row: beside it. Middle: under it, as a subtask. */
  const overRow = (e: DragEvent, c: Card) => {
    if (!drag) return;
    e.stopPropagation();
    if (inside(c, drag)) { setOver(null); return; }
    const r = e.currentTarget.getBoundingClientRect(), y = (e.clientY - r.top) / r.height;
    const up = c.parent ? all.get(c.parent) : undefined;
    const beside = up ? mayGoIn(drag, up) : mayPut(drag, c.group);
    const into = mayGoIn(drag, c);
    const how = into && (!beside || (y > 0.3 && y < 0.7)) ? "into" : beside ? (y < 0.5 ? "before" : "after") : null;
    if (!how) { setOver(null); return; }
    e.preventDefault();
    if (over?.row !== c.id || over.how !== how) setOver({ group: c.group, row: c.id, how });
  };
  const drop = (e: DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    const c = drag, at = over;
    setDrag(null); setOver(null);
    if (!c || !at) return;
    const row = at.row ? all.get(at.row) : undefined;
    if (!row) { if (c.group !== at.group || c.parent) onPlace(c, { group: at.group, parent: null, before: null }); return; }
    if (at.how === "into") { if (c.parent !== row.id) onPlace(c, { group: row.group, parent: row.id, before: null }); openSubs(row.id); return; }
    const parent = row.parent && all.has(row.parent) ? row.parent : null;
    if (by) {  // sorted by a column: only a new group or parent means anything
      if (c.group !== row.group || c.parent !== parent) onPlace(c, { group: row.group, parent, before: null });
      return;
    }
    const line = sibs(row).filter((x) => x.id !== c.id);
    const before = at.how === "before" ? row : line[line.findIndex((x) => x.id === row.id) + 1];
    onPlace(c, { group: row.group, parent, before: before?.id ?? null });
  };

  const rows = (list: Card[], d = 0): ReactNode => order(list.filter(visible)).map((c) => {
    const under = kids.get(c.id) ?? [];
    const isOpen = isWide(c.id) || (filtered && under.some(visible)) || adding === c.id;
    const mayNest = d < 2 && !b.archived && !c.closed_at && (b.manages || c.runs || c.who.includes(uid));
    // One with subtasks always ends in "+ Add a subtask"; one without gets it from the button beside its name.
    const hint = mayNest && (adding === c.id || (under.length > 0 && !filtered));
    const here = drag && over?.row === c.id ? over.how : null;
    return (
      <li key={c.id}>
        <div draggable={mayDrag(c)} onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", tsk(c.n)); setDrag(c); }} onDragEnd={() => { setDrag(null); setOver(null); }}
          onDragOver={(e) => overRow(e, c)} onDrop={drop}
          className={`relative ${drag?.id === c.id ? "opacity-40" : ""} ${here === "into" ? "bg-[color:var(--p-hint-bg)] outline-2 -outline-offset-2 outline-dashed outline-[color:var(--p-accent)]" : ""}`}>
          {(here === "before" || here === "after") && <div className={`absolute inset-x-0 z-20 h-1 rounded bg-[color:var(--p-accent)] ${here === "before" ? "-top-0.5" : "-bottom-0.5"}`} style={{ marginLeft: 10 + d * 24 }} />}
          <TaskRow c={c} depth={d} under={below(c)} selected={selected === c.n} open={isOpen} onOpen={() => open(c.n)} onMore={() => onMore(c)}
            onToggle={under.length ? () => flipSubs(c.id) : undefined} onAdd={mayNest && !(isOpen && hint) ? () => { setAdding(c.id); openSubs(c.id); } : undefined} />
        </div>
        {isOpen && (under.length > 0 || hint) && (
          <ul>{rows(under, d + 1)}{hint && <li><AddRow board={b.id} parent={c} depth={d + 1} autoFocus={adding === c.id} onClose={() => setAdding((x) => (x === c.id ? null : x))} /></li>}</ul>
        )}
      </li>
    );
  });

  const loadPast = async (g: string | null) => {
    try {
      const list = (await rpc<Card[] | null>("tsk_group_done", { p_board: b.id, p_group: g })) ?? [];
      setPast((p) => ({ at: version, by: { ...p.by, [g ?? ""]: list } }));
    } catch (e) { toast({ text: errMsg(e), bad: true }); }
  };
  const shift = (i: number, by1: 1 | -1) => {
    const ids = b.groups.map((g) => g.id);
    [ids[i], ids[i + by1]] = [ids[i + by1]!, ids[i]!];
    run("tsk_order_groups", { p_board: b.id, p_ids: ids });
  };

  const section = (g: GroupInfo | null, i: number) => {
    const key = g?.id ?? "";
    const known = new Set(b.groups.map((x) => x.id));
    const own = (c: Card) => (g ? c.group === g.id : !c.group || !known.has(c.group));
    const mine = cards.filter(own);
    const tops = Array.from(all.values()).filter((c) => own(c) && !(c.parent && all.has(c.parent)));
    // Ticked today: stays where it was, greyed out. After that it's under Completed.
    const past1 = tops.filter((c) => c.closed_at && dayCT(c.closed_at) < today);
    const now = tops.filter((c) => !past1.includes(c));
    const loaded = past.by[key];
    const left = loaded || (project && !g) ? 0 : older[key] ?? 0;
    if (!g && b.groups.length > 0 && !tops.length && !left && (!drag || project)) return null;
    if (!g && project && !tops.length) return null;
    const st = groupState(mine, older[key] ?? 0, boot.statuses, today);
    const isShut = shut.includes(key || "none") && !filtered;
    const finished = past1.filter(visible).sort((x, y) => y.closed_at!.localeCompare(x.closed_at!));
    if (filtered && !now.some(visible) && !finished.length) return null;
    const nSubs = mine.filter((c) => c.parent).length;
    const howMany = count(mine.length - nSubs, "task") + (nSubs ? ` · ${count(nSubs, "subtask")}` : "");
    const loose = !g && b.groups.length > 0;  // a mix of everyone's work, so one status for it would mean nothing
    const target = drag && over?.group === (g?.id ?? null) && !over.row;
    const label = g?.name ?? (project ? "Linked tasks" : b.groups.length ? "Not in a group" : "Tasks");
    const isDone = showDone.includes(key);
    return (
      <section key={key} aria-label={label} onDragOver={(e) => { if (!drag || !mayPut(drag, g?.id ?? null)) return; e.preventDefault(); if (!target) setOver({ group: g?.id ?? null, row: null, how: "after" }); }} onDrop={drop}
        className={`${box} @container overflow-hidden border-l-[5px] ${target ? "outline-2 outline-dashed outline-[color:var(--p-accent)]" : ""}`} style={{ borderLeftColor: g?.color ?? "var(--t-line)" }}>
        <header className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 px-2.5 py-2.5 ${isShut ? "" : "border-b border-[color:var(--t-line)]"}`}>
          <h2 className="!m-0 min-w-0 max-w-full @max-lg:flex-1 font-display text-lg font-bold leading-tight">
            <button type="button" aria-expanded={!isShut} onClick={() => setShut(flip(shut, key || "none"))} className={`flex min-h-8 max-w-full items-center gap-1.5 text-left ${g ? "tsk-ink" : "text-[color:var(--t-muted)]"}`} style={g ? tint(g.color) : undefined}>
              <span aria-hidden className={`grid w-5 shrink-0 place-items-center transition-transform motion-reduce:transition-none ${isShut ? "" : "rotate-90"}`}>›</span><span className="min-w-0 break-words">{label}</span></button>
          </h2>
          <span className="whitespace-nowrap text-xs text-[color:var(--t-muted)] @max-lg:hidden">{howMany}</span>
          {!project && (g?.projects ?? []).map((id) => { const p = board(id); return p && <ProjectChip key={id} p={p} />; })}
          <span className="hidden flex-1 @lg:block" />
          {!loose && st.total > 0 && (
            <span className="flex items-center gap-2 @max-lg:order-last @max-lg:w-full" title={`${st.done} of ${st.total} done. ${st.why}.`}>
              <span role="progressbar" aria-label={`${label} progress`} aria-valuenow={st.pct} aria-valuemin={0} aria-valuemax={100} className="h-2.5 min-w-24 flex-1 overflow-hidden rounded-full bg-[color:var(--t-col)] @lg:w-40 @lg:flex-none [[data-portal-theme=heritage]_&]:bg-[#e6d7b5]">
                <span className="block h-full rounded-full transition-[width] motion-reduce:transition-none" style={{ width: `${st.pct}%`, background: st.pct === 100 ? "#15803d" : g?.color ?? "#0891b2" }} />
              </span>
              <b className="w-9 text-right font-mono text-xs">{st.pct}%</b>
              <span className="whitespace-nowrap text-xs text-[color:var(--t-muted)] @lg:hidden">{howMany}</span>
            </span>
          )}
          {!loose && <span className="tsk-tint whitespace-nowrap rounded-[10px] px-2.5 py-1 text-[11.5px] font-bold" style={tint(st.color)} title={st.why}>{st.label}</span>}
          {g && project && (
            <Pop label={`${g.name}: group options`} title={g.name} width={220} trigger={<span aria-hidden className="grid size-8 place-items-center text-xl font-bold leading-none text-[color:var(--p-accent)]">⋯</span>}>
              {(close) => (
                <>
                  <Link href={boardHref(b.slug)} className="flex min-h-12 items-center rounded-lg px-2.5 text-[color:var(--p-text)]! no-underline hover:bg-[color:var(--p-hint-bg)] md:min-h-8">Open {b.name}</Link>
                  {(project.manages || b.manages) && <Choice onClick={() => { close(); run("tsk_link", { p_project: project.id, p_group: g.id, p_on: false }, `${g.name} is no longer on ${project.name}. It's still on ${b.name}.`); }}>Unlink from this project</Choice>}
                </>
              )}
            </Pop>
          )}
          {g && !project && b.manages && !b.archived && (
            <Pop label={`${g.name}: group options`} title={g.name} width={180} trigger={<span aria-hidden className="grid size-8 place-items-center text-xl font-bold leading-none text-[color:var(--p-accent)]">⋯</span>}>
              {(close) => (
                <>
                  <Choice onClick={() => { close(); setEdit(g); }}>Name, color and people</Choice>
                  {boot.boards.some((p) => p.kind === "project" && p.id !== b.id && !p.archived) && <Choice onClick={() => { close(); setLinking(g.id); }}>Link to a project</Choice>}
                  {i > 0 && <Choice onClick={() => { close(); shift(i, -1); }}>Move up</Choice>}
                  {i < b.groups.length - 1 && <Choice onClick={() => { close(); shift(i, 1); }}>Move down</Choice>}
                  <Choice danger onClick={() => { close(); setGone(g); }}>Delete group</Choice>
                </>
              )}
            </Pop>
          )}
        </header>
        {!isShut && (
          <>
            <div className="overflow-x-auto">
            {now.some(visible) && (
              <RowsHead b={b} by={by} onSort={(col) => setBy(by?.col !== col ? { col, desc: false } : by.desc ? null : { col, desc: true })} />
            )}
            <ul>{rows(now)}</ul>
            </div>
            {!now.length && !mayAdd && <p className="px-4 py-3 text-[13px] text-[color:var(--t-muted)]">Nothing open here.</p>}
            {(mayAdd || (!b.archived && leads(g?.id ?? null))) && !filtered && (g || !project) && <AddRow board={b.id} group={g?.id} />}
            {(finished.length > 0 || (left > 0 && !filtered)) && (
              <div>
                <button type="button" aria-expanded={isDone} onClick={() => setShowDone(flip(showDone, key))} className="flex min-h-10 w-full items-center gap-1.5 px-2.5 text-left text-[13px] font-semibold text-[color:var(--t-muted)] hover:bg-[color:var(--p-hint-bg)]">
                  <span aria-hidden className={`grid w-5 place-items-center text-lg transition-transform motion-reduce:transition-none ${isDone ? "rotate-90" : ""}`}>›</span>Completed · {finished.length + left}</button>
                {isDone && (
                  <div className="border-t border-[color:var(--t-row-line)]">
                    <div className="overflow-x-auto"><ul>{rows(finished)}</ul></div>
                    {left > 0 && <button type="button" onClick={() => loadPast(g?.id ?? null)} className="min-h-10 px-10 text-[13px] font-semibold text-[color:var(--p-accent)] hover:underline">Show {left} finished over a month ago</button>}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </section>
    );
  };

  const sections = [...b.groups.map((g, i) => section(g, i)), section(null, -1)];
  return (
    <ColsProvider b={b}>
    <div className="grid gap-4">
      {sections.some(Boolean) ? sections : <p className={`${box} p-4 text-sm text-[color:var(--t-muted)]`}>No tasks match the filter.</p>}
      {!filtered && !project && (
        <div className="flex flex-wrap items-center gap-3">
          {b.manages && !b.archived && <button type="button" onClick={() => setEdit({ name: "", color: COLORS[(b.groups.length * 3 + 4) % COLORS.length] })} className={btnGhost}>+ Add a group</button>}
          <ColumnsMenu b={b} />
          {b.manages && !b.groups.length && <span className="text-[13px] text-[color:var(--t-muted)]">Groups split the board by what each team is building, like Intake or Drivetrain.</span>}
        </div>
      )}
      {linking && (() => { const g = b.groups.find((x) => x.id === linking); return g && <ProjectPicker b={b} name={g.name} group={g.id} on={g.projects ?? []} onClose={() => setLinking(null)} />; })()}
      {edit && <GroupSheet board={b.id} g={edit} onClose={() => setEdit(null)} />}
      {gone && <HoldConfirm title={`Delete the ${gone.name} group?`} onCancel={() => setGone(null)} onConfirm={() => { run("tsk_delete_group", { p_group: gone.id }, `${gone.name} deleted.`); setGone(null); }}>Its tasks stay on the board, under “Not in a group”. You can restore it for 30 days, under Deleted.</HoldConfirm>}
    </div>
    </ColsProvider>
  );
}

function GroupSheet({ board, g, onClose }: { board: string; g: Partial<GroupInfo>; onClose: () => void }) {
  const { boot, run } = useTasks();
  const [leads, setLeads] = useState<string[]>(g.leads ?? []);
  const [picking, setPicking] = useState(false);
  const toggle = (id: string) => setLeads((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  const [name, setName] = useState(g.name ?? "");
  const [color, setColor] = useState(g.color ?? COLORS[4]!);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const r = await run("tsk_save_group", { p: { id: g.id ?? "", board, name, color, leads } }, g.id ? "Group saved." : `${name.trim()} added.`);
    setBusy(false);
    if (r !== undefined) onClose();
  };
  return (
    <Sheet title={g.id ? `Edit ${g.name}` : "Add a group"} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="grid gap-4 text-sm">
        <label className="grid gap-1.5"><span className={lbl}>Name</span><input value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} placeholder="e.g. Intake" className={inputCls} /></label>
        <div className="grid gap-1.5"><span className={lbl}>Color</span><ColorPick value={color} colors={COLORS} onPick={setColor} /></div>
        <div className="grid gap-1.5">
          <span className={lbl}>People who run it</span>
          <p className="text-[color:var(--t-muted)]">They can add, edit, assign, check and delete every task in this group. The people who run the whole board can already.</p>
          <div className="flex flex-wrap gap-1.5">
            {leads.map((id) => <button key={id} type="button" onClick={() => toggle(id)} className={btnSmall}>{boot.people.find((p) => p.id === id)?.name ?? "Former member"} ×</button>)}
            <button type="button" aria-expanded={picking} onClick={() => setPicking((v) => !v)} className={btnSmall}>{picking ? "Close" : "+ Add"}</button>
          </div>
          {picking && <PeoplePicker people={boot.people} picked={leads} onToggle={toggle} />}
        </div>
        <button disabled={busy || !name.trim()} className={`${btnCta} ${bigBtn}`}>{busy ? "Saving…" : "Save"}</button>
      </form>
    </Sheet>
  );
}
