"use client";
import Link from "next/link";
import { useRef, useState, type DragEvent, type TouchEvent } from "react";
import { addDays, canMove, daysBetween, sortCards, taskHref, todayCT, tsk, waitsFor, waitText, type Card, type Sort, type Status } from "@/lib/tasks";
import { readCache, writeCache } from "@/lib/tasks-client";
import { QuickAdd } from "./AddSheet";
import { BoardSheet } from "./BoardSheet";
import { box, btnCta, bigBtn, btnGhost, chipBtn, inputCls, lbl, Loading, panelClick, Sheet, solidBtn, tint, toast } from "./bits";
import { PatchContext } from "./fields";
import { useBoardData } from "./board-data";
import { FoldButtons } from "./FoldButtons";
import { GroupList } from "./Groups";
import { usePanel } from "./panel";
import { ProgressSheet } from "./Progress";
import { LinkedBoards, LinkSheet, ProjectSummary, useSources } from "./Project";
import { AddFab, ErrorBox, h1Cls, Seg, TaskPage, useTasks } from "./shell";
import { MoreButton, useCardSheets } from "./sheets";
import { TaskCard } from "./TaskCard";
import { StatsButton } from "./StatsButton";
import { TextSizeButton } from "./TextSizeButton";
import { TrashSheet } from "./Trash";

type Show = "all" | "mine" | "week" | "high" | "help";
type View = "list" | "board" | "timeline";
const SHOWS: { key: Show; label: string }[] = [{ key: "all", label: "Everyone" }, { key: "mine", label: "Only mine" }, { key: "week", label: "Due this week" }, { key: "high", label: "High priority" }, { key: "help", label: "Needs help" }];
const SORTS: { key: Sort; label: string }[] = [{ key: "board", label: "Board order" }, { key: "due", label: "Due" }, { key: "priority", label: "Priority" }];

export default function BoardPage({ slug }: { slug: string }) {
  const { uid, boot, board, add, can } = useTasks();
  const b = boot.boards.find((x) => x.slug === slug);
  const { data, error, fresh, far, patch, move, place } = useBoardData(slug);
  const [view, pickView] = useState<View>(() => readCache<View>(uid, "view") ?? "list");
  const setView = (v: View) => { pickView(v); writeCache(uid, "view", v); };
  const [show, setShow] = useState<Show>("all");
  const [label, setLabel] = useState("");
  const [who, setWho] = useState("");
  const [grp, setGrp] = useState("");
  const [sort, setSort] = useState<Sort>("board");
  const [phoneCol, setPhoneCol] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"filter" | "sort" | "settings" | "trash" | "link" | "progress" | null>(null);
  const [drag, setDrag] = useState<Card | null>(null);
  const [over, setOver] = useState<{ col: string; before: string | null } | null>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);
  const panel = usePanel();
  const sources = useSources(b);
  const today = todayCT();

  const sheets = useCardSheets(move, place);

  if (!b) {
    return <TaskPage title="Board"><ErrorBox>That board is gone, or you can&apos;t see it.</ErrorBox><Link href="/portal/tasks/boards">All boards →</Link></TaskPage>;
  }
  const fits = (c: Card) =>
    (show === "all" || (show === "mine" ? c.who.includes(uid) : show === "week" ? !!c.due && c.due <= addDays(today, 6) && !c.closed_at : show === "high" ? c.priority === "high" || c.priority === "urgent" : !!c.help))
    && (!label || c.labels.some((l) => l.id === label)) && (!grp || (grp === "none" ? !c.group : c.group === grp)) && (!who || (who === "none" ? !c.who.length : c.who.includes(who)));
  const treeIds = [b.id, ...sources.map((s) => s.id)];
  const shown = (data?.cards ?? []).filter(fits), shownFar = far.filter(fits), shownAll = [...shown, ...shownFar];
  const n = b.sum ?? b;
  const mayLink = b.kind === "project" && b.manages && !b.archived;
  const filters = (show !== "all" ? 1 : 0) + (label ? 1 : 0) + (who ? 1 : 0) + (grp ? 1 : 0);
  const inCol = (s: Status) => {
    const list = shownAll.filter((c) => c.status === s.id);
    // Whoever needs help comes first, longest wait at the top.
    const help = list.filter((c) => c.help).sort((a, z) => a.help!.at.localeCompare(z.help!.at));
    return s.kind === "done" ? list.sort((a, z) => (z.closed_at ?? "").localeCompare(a.closed_at ?? "")) : [...help, ...sortCards(list.filter((c) => !c.help), sort)];
  };
  const mayAdd = (s: Status) => !b.archived && (b.manages ? s.kind === "idea" || s.kind === "ready" : s.kind === "idea" && can("propose"));
  const draggable = (c: Card) => { const on = board(c.board); return !!on && !on.archived && (on.manages || c.lead || c.who.includes(uid)); };

  const drop = (e: DragEvent, s: Status) => {
    e.preventDefault();
    const c = drag, at = over;
    setDrag(null); setOver(null);
    if (!c) return;
    const on = board(c.board);
    if (!on || !canMove(boot, on, c, s)) {
      toast({ text: on && waitText(c) && ["active", "review", "done"].includes(s.kind) ? `${waitText(c)}.` : s.kind === "done" ? "This board checks finished work, so someone else who runs it closes the task." : `You can't move this to ${s.name}.`, bad: true });
    } else if (s.kind === "blocked" && s.id !== c.status) sheets.block(c, s.id);
    else if (s.id !== c.status || (at?.before && at.before !== c.id) || (at && !at.before)) move(c, s, sort === "board" && at?.before !== c.id ? at?.before ?? null : null);
  };

  const cols = boot.statuses;
  const onPhone = cols.find((s) => s.id === phoneCol) ?? cols.find((s) => s.kind === "active") ?? cols[0]!;
  const swipe = (dir: 1 | -1) => { const to = cols[cols.findIndex((s) => s.id === onPhone.id) + dir]; if (to) setPhoneCol(to.id); };
  const touchProps = {
    onTouchStart: (e: TouchEvent) => { touch.current = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY }; },
    onTouchEnd: (e: TouchEvent) => {
      const s = touch.current, t = e.changedTouches[0]!;
      touch.current = null;
      if (s && Math.abs(t.clientX - s.x) > 70 && Math.abs(t.clientY - s.y) < 50) swipe(t.clientX < s.x ? 1 : -1);
    },
  };
  /** Press and hold a card to move it. */
  const holdProps = (c: Card) => ({
    onTouchStart: () => { press.current = setTimeout(() => { navigator.vibrate?.(15); sheets.open(c); }, 550); },
    onTouchMove: () => { if (press.current) clearTimeout(press.current); },
    onTouchEnd: () => { if (press.current) clearTimeout(press.current); },
    onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault(),
  });

  const labelSelect = <select value={label} onChange={(e) => setLabel(e.target.value)} aria-label="Label" className={inputCls}><option value="">Any label</option>{data?.labels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>;
  const whoSelect = <select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Person" className={inputCls}><option value="">Anyone</option><option value="none">Nobody yet</option>{boot.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>;
  const groupSelect = <select value={grp} onChange={(e) => setGrp(e.target.value)} aria-label="Group" className={inputCls}><option value="">Any group</option>{b.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}{sources.map((s) => s.groups.map((g) => <option key={g.id} value={g.id}>{s.name}: {g.name}</option>))}<option value="none">Not in a group</option></select>;
  const seasonLabel = `${Number(b.season.slice(0, 4)) + 1} season`;

  return (
    <PatchContext.Provider value={patch}>
    <TaskPage aside={panel.aside}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className={lbl}>{b.kind === "subteam" ? "Sub-team board" : b.kind === "board" ? "Board" : "Project"} · {seasonLabel}{b.staff_only ? " · Mentors and Leads only" : ""}{b.archived ? " · Archived" : ""}</div>
          <div className="flex flex-wrap items-center gap-x-2.5">
            <h1 className={h1Cls}>{b.name}</h1>
            <span className="tsk-tint rounded-[10px] px-2 py-0.5 text-[11px] font-semibold" style={tint("#b45309")}>{n.open} open{n.help ? ` · ${n.help} need${n.help === 1 ? "s" : ""} help` : ""}{n.blocked ? ` · ${n.blocked} blocked` : ""}{n.late ? ` · ${n.late} late` : ""}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="hidden md:block"><Seg label="View" active={view} onPick={(k) => setView(k as View)} items={[{ key: "list", label: "List" }, { key: "board", label: "Board" }, { key: "timeline", label: "Timeline" }]} /></div>
          {mayLink && <button type="button" onClick={() => setSheet("link")} className={btnGhost}>Link groups</button>}
          <button type="button" onClick={() => setSheet("progress")} title="Chart, spreadsheet and TV view" className={btnGhost}>Progress</button>
          {b.manages && <button type="button" onClick={() => setSheet("trash")} title="Restore what was deleted from this board" className={btnGhost}>Deleted</button>}
          {can("boards") && <button type="button" onClick={() => setSheet("settings")} aria-label="Board settings" title="Board settings" className={`${btnGhost} !px-2.5`}>⚙</button>}
          {!b.archived && (b.manages || can("propose")) && <button type="button" onClick={() => add({ board: b.id })} className={`${solidBtn} !hidden md:!inline-flex`}>{b.manages ? "+ New task" : "+ Suggest a task"}</button>}
        </div>
      </div>
      {error && <div className="mt-3"><ErrorBox>{error}</ErrorBox></div>}

      {/* Filters: chips on wider screens, a sheet on phones */}
      <div className="mt-3 hidden flex-wrap items-center gap-2 text-[12.5px] md:flex">
        <span className="text-[color:var(--t-muted)]">Filter:</span>
        {SHOWS.filter((s) => s.key !== "help" || n.help > 0 || show === "help").map((s) => (
          <button key={s.key} type="button" aria-pressed={show === s.key} onClick={() => setShow(s.key)}
            className={`rounded-[10px] border px-2 py-0.5 text-[11px] font-semibold ${show === s.key ? "border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "portal-surface border-[color:var(--t-band-line)] bg-[color:var(--p-surface)] !text-[color:var(--p-accent)]"}`}>{s.label}</button>
        ))}
        <button type="button" onClick={() => setSheet("filter")} className="text-[11px] font-semibold text-[color:var(--p-accent)] underline-offset-2 hover:underline">{label || who || grp ? "Group, label or person (on)" : "More…"}</button>
        {view === "board" && sort !== "board" && <button type="button" onClick={() => setSort("board")} className="text-[11px] font-semibold text-[color:var(--p-accent)]">Sorted by {sort === "due" ? "due date" : "priority"} ×</button>}
        {view === "list" && <FoldButtons boards={treeIds} className="ml-auto" />}
      </div>
      {!data && (fresh ? null : <div className="mt-4"><Loading /></div>)}

      {/* Phones: groups, or one status at a time */}
      <div className="mt-3 flex flex-wrap items-center gap-1.5 md:hidden">
        <Seg label="View" active={view === "board" ? "board" : "list"} onPick={(k) => setView(k as View)} items={[{ key: "list", label: "Groups" }, { key: "board", label: "By status" }]} />
        <div className="ml-auto flex items-center gap-1.5">
          <TextSizeButton />
          <StatsButton />
          <button type="button" onClick={() => setSheet("filter")} className={chipBtn(filters > 0)}>Filter{filters ? ` (${filters})` : ""}</button>
        </div>
      </div>
      {view !== "board" && <FoldButtons boards={treeIds} className="mt-1.5 justify-end md:hidden" />}
      {data && !filters && <ProjectSummary b={b} cards={data.cards} older={data.older} linked={far} linkedOlder={data.linked_older ?? {}} />}
      {data && mayLink && !sources.length && !filters && (
        <div className={`${box} mt-4 flex flex-wrap items-center gap-3 px-4 py-3 text-sm`}><p className="min-w-48 flex-1">Working with sub-teams on this? Link their groups to see everyone&apos;s progress here. You can also just add tasks below.</p><button type="button" onClick={() => setSheet("link")} className={btnGhost}>Link groups or tasks</button></div>
      )}
      {data && view !== "board" && sources.length > 0 && <div className={`pt-5 ${view === "timeline" ? "md:hidden" : ""}`}><LinkedBoards b={b} linked={far} shown={shownFar} filtered={filters > 0} older={data.linked_older ?? {}} selected={panel.n} open={panel.open} onMore={sheets.open} onPlace={place} />
        {(!filters || shown.length > 0) && <h2 className="font-body text-sm font-bold">Only on this project</h2>}</div>}
      {data && view !== "board" && (!filters || shown.length > 0 || !shownFar.length) && <div className={`pt-3 md:pt-4 ${view === "timeline" ? "md:hidden" : ""}`}><GroupList key={b.id} b={b} cards={data.cards} shown={shown} filtered={filters > 0} older={data.older} selected={panel.n} open={panel.open} onMore={sheets.open} onPlace={place} /></div>}
      {data && view === "board" && (
        <div className="md:hidden" {...touchProps}>
          <div className="-mx-4 mt-3 flex gap-1.5 overflow-x-auto px-4 pb-1" role="tablist" aria-label="Status">
            {cols.map((s) => (
              <button key={s.id} type="button" role="tab" aria-selected={s.id === onPhone.id} ref={s.id === onPhone.id ? (el) => { el?.scrollIntoView({ block: "nearest", inline: "center" }); } : undefined}
                onClick={() => setPhoneCol(s.id)} className={chipBtn(s.id === onPhone.id)}>{s.name} {shownAll.filter((c) => c.status === s.id).length}</button>
            ))}
          </div>
          <div className="mb-2.5 mt-1.5 flex items-center gap-1.5">
            <button type="button" onClick={() => setSheet("sort")} className={chipBtn(false)}>Sort: {SORTS.find((s) => s.key === sort)!.label} ▾</button>
            <span className="ml-auto whitespace-nowrap text-[11px] text-[color:var(--t-muted)]" aria-hidden>‹ swipe ›</span>
          </div>
          <div className="grid min-h-[40vh] content-start gap-2">
            {inCol(onPhone).map((c) => <div key={c.id} {...holdProps(c)} className="select-none"><TaskCard c={c} showBoard={c.board !== b.id} showGroup actions={<MoreButton c={c} onClick={() => sheets.open(c)} />} /></div>)}
            {!inCol(onPhone).length && <p className={`${box} p-4 text-sm text-[color:var(--t-muted)]`}>{filters ? "Nothing here matches the filter." : `Nothing in ${onPhone.name}.`}</p>}
          </div>
        </div>
      )}

      {data && view === "board" && (
        <div className="hidden overflow-x-auto pt-4 md:block">
          <div className="grid min-h-[60vh] gap-3" style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(170px, 1fr))` }}>
            {cols.map((s) => {
              const list = inCol(s);
              return (
                <section key={s.id} aria-label={s.name} onDragOver={(e) => { if (!drag) return; e.preventDefault(); if (over?.col !== s.id || over.before) setOver({ col: s.id, before: null }); }} onDrop={(e) => drop(e, s)}
                  className={`min-w-0 rounded-xl p-2.5 ${s.kind === "blocked" ? "bg-[color:var(--t-col-blocked)]" : "bg-[color:var(--t-col)]"} ${over?.col === s.id && drag ? "outline-2 outline-dashed outline-[color:var(--p-accent)]" : ""}`}>
                  <h2 className="mx-0.5 mb-2.5 mt-0.5 flex items-center gap-1.5 font-body text-[13px] font-bold text-[color:var(--t-title)]">{s.name}
                    <span className="portal-surface rounded-lg bg-[color:var(--p-surface)] px-1.5 font-mono text-[11px] font-normal !text-[color:var(--p-accent)]">{list.length}</span></h2>
                  {list.map((c) => (
                    <div key={c.id} draggable={draggable(c)} className="mb-2"
                      onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", tsk(c.n)); setDrag(c); }} onDragEnd={() => { setDrag(null); setOver(null); }}
                      onDragOver={(e) => { if (!drag || sort !== "board" || s.kind === "done") return; e.preventDefault(); e.stopPropagation(); if (over?.before !== c.id) setOver({ col: s.id, before: c.id }); }}>
                      {drag && over?.before === c.id && drag.id !== c.id && <div className="mb-2 h-1 rounded bg-[color:var(--p-accent)]" />}
                      <TaskCard c={c} showBoard={c.board !== b.id} showGroup={c.board === b.id} selected={panel.n === c.n} dragging={drag?.id === c.id} onOpen={() => panel.open(c.n)} />
                    </div>
                  ))}
                  {mayAdd(s) && <QuickAdd board={b.id} status={s.id} compact />}
                </section>
              );
            })}
          </div>
          {data.closed > data.cards.filter((c) => c.closed_at).length && <p className="mt-2 text-xs text-[color:var(--t-muted)]">Finished tasks leave the board after 30 days. Search still finds them.</p>}
        </div>
      )}
      {data && view === "timeline" && <div className="hidden pt-4 md:block"><Timeline cards={shownAll.filter((c) => !c.closed_at)} open={panel.open} /></div>}

      {sheet === "filter" && (
        <Sheet title="Filter" onClose={() => setSheet(null)}>
          <div className="grid gap-4">
            <div className="flex flex-wrap gap-1.5">{SHOWS.map((s) => <button key={s.key} type="button" aria-pressed={show === s.key} onClick={() => setShow(s.key)} className={chipBtn(show === s.key)}>{s.label}</button>)}</div>
            {(b.groups.length > 0 || sources.length > 0) && <div className="grid gap-1.5"><span className={lbl}>Group</span>{groupSelect}</div>}
            <div className="grid gap-1.5"><span className={lbl}>Label</span>{labelSelect}</div>
            <div className="grid gap-1.5"><span className={lbl}>Person</span>{whoSelect}</div>
            <div className={`hidden gap-1.5 ${view === "board" ? "md:grid" : ""}`}><span className={lbl}>Sort</span><div className="flex gap-1.5">{SORTS.map((s) => <button key={s.key} type="button" aria-pressed={sort === s.key} onClick={() => setSort(s.key)} className={chipBtn(sort === s.key)}>{s.label}</button>)}</div></div>
            <div className="flex gap-2">
              <button type="button" onClick={() => { setShow("all"); setLabel(""); setWho(""); setGrp(""); setSort("board"); }} className={`${btnGhost} flex-1`}>Clear</button>
              <button type="button" onClick={() => setSheet(null)} className={`${btnCta} ${bigBtn}`}>Show {shownAll.length}</button>
            </div>
          </div>
        </Sheet>
      )}
      {sheet === "sort" && (
        <Sheet title="Sort by" onClose={() => setSheet(null)}>
          <div className="grid gap-2">{SORTS.map((s) => <button key={s.key} type="button" aria-pressed={sort === s.key} onClick={() => { setSort(s.key); setSheet(null); }} className={`min-h-12 rounded-xl border-2 px-4 text-left font-semibold ${sort === s.key ? "border-[color:var(--p-cta-bg)]" : "border-[color:var(--p-border)]"}`}>{s.label}</button>)}</div>
        </Sheet>
      )}
      {sheet === "settings" && <BoardSheet b={b} labels={b.manages ? data?.labels : undefined} onClose={() => setSheet(null)} />}
      {sheet === "progress" && <ProgressSheet b={b} onClose={() => setSheet(null)} />}
      {sheet === "link" && <LinkSheet b={b} linked={far} onClose={() => setSheet(null)} />}
      {sheet === "trash" && <TrashSheet b={b} onClose={() => setSheet(null)} />}
      {!b.archived && <AddFab defaults={{ board: b.id }} />}
      {sheets.sheets}
    </TaskPage>
    </PatchContext.Provider>
  );
}

const th = "border-b border-[color:var(--t-line)] px-3.5 py-2.5 text-left text-[11px] font-bold uppercase tracking-[0.05em] text-[color:var(--t-muted)]";
/** Start to due, by week. A task with only one of the two dates shows as a single day. */
/** Height of a line on the timeline, so the arrows know where each one is. */
const ROW = 41;
function Timeline({ cards, open }: { cards: Card[]; open: (n: number) => void }) {
  const { status } = useTasks();
  const today = todayCT();
  const dated = cards.filter((c) => c.start || c.due).map((c) => { const a = c.start ?? c.due!, z = c.due ?? c.start!; return { c, a: a < z ? a : z, z: a < z ? z : a }; }).sort((x, y) => x.a.localeCompare(y.a) || x.z.localeCompare(y.z));
  if (!dated.length) return <p className={`${box} p-4 text-sm text-[color:var(--t-muted)]`}>Give tasks a start or due date to see them here.</p>;
  const monday = (d: string) => addDays(d, -((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7));
  const min = monday([today, ...dated.map((d) => d.a)].sort()[0]!);
  const last = [today, ...dated.map((d) => d.z)].sort().at(-1)!;
  const weeks = Math.max(4, Math.floor(daysBetween(min, last) / 7) + 1);
  const days = weeks * 7;
  const pct = (d: string) => (daysBetween(min, d) / days) * 100;
  const undated = cards.length - dated.length;
  // From the end of a task to the start of each one that waits for it.
  const lines = dated.flatMap((d, i) => waitsFor(d.c).flatMap((w) => {
    const j = dated.findIndex((x) => x.c.n === w.n);
    return j < 0 ? [] : [{ id: w.id, x1: pct(addDays(dated[j]!.z, 1)), y1: j * ROW + ROW / 2, x2: pct(d.a), y2: i * ROW + ROW / 2, late: dated[j]!.z > d.a }];
  }));
  return (
    <>
      <div className={`${box} overflow-x-auto`}>
        <div className="relative grid" style={{ minWidth: 240 + weeks * 90, gridTemplateColumns: "240px 1fr" }}>
          <div className={th}>Task</div>
          <div className="flex border-b border-[color:var(--t-line)]">
            {Array.from({ length: weeks }, (_, i) => <div key={i} className="flex-1 border-l border-[color:var(--t-row-line)] px-1.5 py-2.5 text-[11px] font-bold text-[color:var(--t-muted)]">{new Date(`${addDays(min, i * 7)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}</div>)}
          </div>
          {dated.map(({ c, a, z }) => {
            const s = status(c.status);
            const late = !!c.due && c.due < today;
            return (
              <div key={c.id} className="contents text-[13px]">
                <div className="truncate border-b border-[color:var(--t-row-line)] px-3.5 py-2.5" style={{ height: ROW }}><Link href={taskHref(c.n)} onClick={panelClick(() => open(c.n))} title={c.title} className="font-semibold text-[color:var(--p-text)]! no-underline hover:underline">{c.title}</Link></div>
                <div className="relative border-b border-[color:var(--t-row-line)]" style={{ backgroundImage: "linear-gradient(to right, var(--t-row-line) 1px, transparent 1px)", backgroundSize: `${100 / weeks}% 100%` }}>
                  <div className="absolute inset-y-0 w-0.5 bg-[#dc2626]" style={{ left: `${pct(today) + 50 / days}%` }} aria-hidden />
                  <button type="button" onClick={() => open(c.n)} title={`${tsk(c.n)} ${c.title}: ${a === z ? a : `${a} to ${z}`} · ${s?.name}`} className={`absolute inset-y-2 min-w-3 overflow-hidden whitespace-nowrap rounded-md px-1.5 text-left text-[11px] font-semibold text-white ${late ? "ring-2 ring-[#dc2626]" : ""}`}
                    style={{ left: `${pct(a)}%`, width: `${((daysBetween(a, z) + 1) / days) * 100}%`, background: s?.color }}>{daysBetween(a, z) >= 5 ? s?.name : ""}<span className="sr-only">{c.title}</span></button>
                </div>
              </div>
            );
          })}
          {lines.length > 0 && (
            <div aria-hidden className="pointer-events-none absolute bottom-0 left-[240px] right-0" style={{ height: dated.length * ROW }}>
              <svg className="absolute inset-0 size-full" viewBox={`0 0 100 ${dated.length * ROW}`} preserveAspectRatio="none">
                {lines.map((l) => { const out = l.x1 + 40 / days; return <path key={l.id} d={`M${l.x1} ${l.y1}H${out}V${l.y2 + (l.y1 < l.y2 ? -ROW / 2 : ROW / 2)}H${l.x2 - 40 / days}V${l.y2}H${l.x2}`} fill="none" stroke={l.late ? "#dc2626" : "#8a7350"} strokeWidth="1.75" strokeDasharray={l.late ? "5 3" : undefined} vectorEffect="non-scaling-stroke" />; })}
              </svg>
              {lines.map((l) => <span key={l.id} className="absolute border-y-[5px] border-l-[7px] border-y-transparent" style={{ left: `calc(${l.x2}% - 6px)`, top: l.y2 - 5, borderLeftColor: l.late ? "#dc2626" : "#8a7350" }} />)}
            </div>
          )}
        </div>
      </div>
      {lines.length > 0 && <p className="mt-2 text-xs text-[color:var(--t-muted)]">Lines run from a task to the ones waiting for it.{lines.some((l) => l.late) && <b className="text-[color:var(--t-late)]"> Red and dashed: the first one ends after the next should start.</b>}</p>}
      <p className="mt-2 text-xs text-[color:var(--t-muted)]">The red line is today.{undated > 0 && ` ${undated} task${undated === 1 ? " has" : "s have"} no dates, so ${undated === 1 ? "it isn't" : "they aren't"} shown.`}</p>
    </>
  );
}
