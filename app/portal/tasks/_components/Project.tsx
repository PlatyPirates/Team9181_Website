"use client";
// Projects: a board that also shows groups and single tasks linked from other boards. They stay on their own boards.
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { boardHref, groupState, todayCT, tsk, type Board, type Card, type GroupState } from "@/lib/tasks";
import { rpc } from "@/lib/tasks-client";
import { box, btnSmall, inputCls, lbl, Sheet, tint } from "./bits";
import { GroupList, type Place } from "./Groups";
import { useTasks } from "./shell";

/** The boards a project links to, each cut down to its linked groups. Boards of one season come in the order they were linked. */
export function useSources(b: Board | undefined): Board[] {
  const { board } = useTasks();
  const links = b?.links ?? [];
  return Array.from(new Set(links.map((l) => l.board))).flatMap((id) => {
    const src = board(id);
    return src ? [{ ...src, groups: src.groups.filter((g) => links.some((l) => l.group === g.id)) }] : [];
  });
}
const sum = (older: Record<string, number>, keys: string[]) => keys.reduce((n, k) => n + (older[k] ?? 0), 0);
const keysOf = (src: Board) => [src.id, ...src.groups.map((g) => g.id)];

function Progress({ name, st, color, big }: { name: string; st: GroupState; color: string; big?: boolean }) {
  return (
    <span className="flex items-center gap-2" title={`${st.done} of ${st.total} done. ${st.why}.`}>
      <span role="progressbar" aria-label={`${name} progress`} aria-valuenow={st.pct} aria-valuemin={0} aria-valuemax={100} className={`min-w-16 flex-1 overflow-hidden rounded-full bg-[color:var(--t-col)] [[data-portal-theme=heritage]_&]:bg-[#e6d7b5] ${big ? "h-3.5" : "h-2"}`}>
        <span className="block h-full rounded-full transition-[width] motion-reduce:transition-none" style={{ width: `${st.pct}%`, background: st.pct === 100 ? "#15803d" : color }} />
      </span>
      <b className={`w-10 text-right font-mono ${big ? "text-sm" : "text-xs"}`}>{st.pct}%</b>
      <span className="tsk-tint w-[8.2rem] whitespace-nowrap rounded-[10px] px-2 py-0.5 text-center text-[11.5px] font-bold" style={tint(st.color)}>{st.label}</span>
    </span>
  );
}

/** How the whole project is going, then each board's share of it. */
export function ProjectSummary({ b, cards, older, linked, linkedOlder }: { b: Board; cards: Card[]; older: Record<string, number>; linked: Card[]; linkedOlder: Record<string, number> }) {
  const { boot } = useTasks();
  const sources = useSources(b);
  const today = todayCT();
  if (!sources.length) return null;
  const own = sum(older, Object.keys(older)), all = groupState([...cards, ...linked], own + sum(linkedOlder, Object.keys(linkedOlder)), boot.statuses, today);
  const line = (name: ReactNode, key: string, label: string, st: GroupState, color: string) => (
    <li key={key} className="grid gap-x-3 gap-y-0.5 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)] sm:items-center"><span className="min-w-0 truncate text-[13px] font-semibold">{name}</span><Progress name={label} st={st} color={color} /></li>
  );
  return (
    <section aria-label="Whole project" className={`${box} mt-4 border-l-[5px] px-4 py-3.5`} style={{ borderLeftColor: b.color }}>
      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3"><h2 className="font-display text-lg font-bold text-[color:var(--t-title)]">Whole project</h2><span className="text-xs text-[color:var(--t-muted)]">{all.done} of {all.total} done · {all.why}</span></div>
      <Progress name={b.name} st={all} color={b.color} big />
      <ul className="mt-3 grid gap-2 border-t border-[color:var(--t-row-line)] pt-3">
        {sources.map((s) => line(<Link href={boardHref(s.slug)} className="text-inherit! no-underline hover:underline">{s.name}</Link>, s.id, s.name, groupState(linked.filter((c) => c.board === s.id), sum(linkedOlder, keysOf(s)), boot.statuses, today), s.color))}
        {cards.length + own > 0 && line("Only on this project", "own", "Only on this project", groupState(cards, own, boot.statuses, today), b.color)}
      </ul>
    </section>
  );
}

/** The linked groups and tasks, board by board. They work here just like on their own board. */
export function LinkedBoards({ b, linked, shown, filtered, older, selected, open, onMore, onPlace }: {
  b: Board; linked: Card[]; shown: Card[]; filtered: boolean; older: Record<string, number>; selected: number | null; open: (n: number) => void; onMore: (c: Card) => void; onPlace: (c: Card, to: Place) => void;
}) {
  const sources = useSources(b);
  return sources.map((s) => {
    const of = (list: Card[]) => list.filter((c) => c.board === s.id);
    if (filtered && !of(shown).length) return null;
    return (
      <section key={s.id} aria-label={`From ${s.name}`} className="mb-6">
        <h2 className="mb-2 flex items-center gap-2 font-body text-sm font-bold"><span aria-hidden className="size-2.5 rounded-full" style={{ background: s.color }} />From <Link href={boardHref(s.slug)}>{s.name}</Link>{s.archived && <span className="font-normal text-[color:var(--t-muted)]">(archived)</span>}</h2>
        <GroupList b={s} project={b} cards={of(linked)} shown={of(shown)} filtered={filtered} older={{ ...older, "": older[s.id] ?? 0 }} selected={selected} open={open} onMore={onMore} onPlace={onPlace} />
      </section>
    );
  });
}

const row = "flex min-h-11 items-center gap-2.5 border-b border-[color:var(--t-row-line)] px-3 py-1.5 last:border-b-0";
const dot = (color: string) => <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: color }} />;

/** Pick what a project links to. */
export function LinkSheet({ b, linked, onClose }: { b: Board; linked: Card[]; onClose: () => void }) {
  const { boot, board, run } = useTasks();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ q: string; cards: Card[] }>({ q: "", cards: [] });
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    if (!q.trim()) return;
    let live = true;
    const t = setTimeout(() => rpc<Card[]>("tsk_search", { p_q: q }).then((r) => live && setFound({ q, cards: (r ?? []).filter((c) => c.board !== b.id && !c.closed_at).slice(0, 8) })).catch(() => {}), 250);
    return () => { live = false; clearTimeout(t); };
  }, [q, b.id]);
  const links = b.links ?? [];
  const link = async (what: { p_group?: string; p_task?: string }, on: boolean) => {
    setBusy(what.p_group ?? what.p_task!);
    await run("tsk_link", { p_project: b.id, ...what, p_on: on });
    setBusy(null);
  };
  const make = async (x: Board) => {
    setBusy(x.id);
    const id = await run<string>("tsk_save_group", { p: { id: "", board: x.id, name: b.name, color: b.color } });
    if (id) await run("tsk_link", { p_project: b.id, p_group: id }, `${b.name} group added to ${x.name} and linked.`);
    setBusy(null);
  };
  const others = boot.boards.filter((x) => x.id !== b.id && (!x.archived || links.some((l) => l.board === x.id)));
  const singles = links.filter((l) => l.task);
  const isIn = (c: Card) => links.some((l) => l.task === c.id || (l.group && l.group === c.group)) || linked.some((x) => x.id === c.id);
  const toggle = (on: boolean, name: string, id: string, go: () => void) => (
    <button type="button" aria-pressed={on} aria-label={`${on ? "Unlink" : "Link"} ${name}`} disabled={!!busy} onClick={go} className={`${btnSmall} shrink-0`}>{busy === id ? "Saving…" : on ? "✓ Linked · Unlink" : "Link"}</button>
  );
  return (
    <Sheet title={`Link work to ${b.name}`} onClose={onClose}>
      <div className="grid gap-4 text-sm">
        <p className="text-[color:var(--t-muted)]">Linked work stays on its own board, and the people there keep running it. It shows here too, and counts toward this project.</p>
        <div className="grid gap-3">
          <span className={lbl}>Groups</span>
          {others.map((x) => (
            <section key={x.id} aria-label={x.name} className="rounded-xl border border-[color:var(--p-border)]">
              <h3 className={`${row} font-body font-bold`}>{dot(x.color)}<span className="min-w-0 flex-1 break-words">{x.name}</span>
                {x.manages && !x.archived && !x.groups.some((g) => g.name.trim().toLowerCase() === b.name.trim().toLowerCase()) && <button type="button" disabled={!!busy} onClick={() => make(x)} aria-label={`Add a ${b.name} group to ${x.name} and link it`} className={btnSmall}>{busy === x.id ? "Adding…" : `+ New “${b.name}” group`}</button>}</h3>
              {x.groups.map((g) => { const on = links.some((l) => l.group === g.id); return <div key={g.id} className={`${row} pl-8`}><span className="tsk-ink min-w-0 flex-1 break-words font-semibold" style={tint(g.color)}>{g.name}</span>{toggle(on, `${g.name} from ${x.name}`, g.id, () => link({ p_group: g.id }, !on))}</div>; })}
              {!x.groups.length && <p className="px-3 py-2 pl-8 text-[color:var(--t-muted)]">No groups yet.</p>}
            </section>
          ))}
        </div>
        <div className="grid gap-2">
          <span className={lbl}>Single tasks</span>
          {singles.length > 0 && <div className="rounded-xl border border-[color:var(--p-border)]">{singles.map((l) => { const c = linked.find((x) => x.id === l.task); return <div key={l.task} className={row}><span className="min-w-0 flex-1 break-words">{c ? <><span className="font-mono text-xs">{tsk(c.n)}</span> {c.title}</> : "A finished task"} <span className="text-[color:var(--t-muted)]">· {board(l.board)?.name}</span></span>{toggle(true, c?.title ?? "task", l.task!, () => link({ p_task: l.task! }, false))}</div>; })}</div>}
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or number" aria-label="Find a task to link" className={inputCls} />
          {q.trim() && found.cards.length > 0 && <div className="rounded-xl border border-[color:var(--p-border)]">{found.cards.map((c) => <div key={c.id} className={row}><span className="min-w-0 flex-1 break-words"><span className="font-mono text-xs">{tsk(c.n)}</span> {c.title} <span className="text-[color:var(--t-muted)]">· {board(c.board)?.name}</span></span>{isIn(c) ? <span className="text-xs font-semibold">✓ On this project</span> : toggle(false, c.title, c.id, () => link({ p_task: c.id }, true))}</div>)}</div>}
          {q.trim() && found.q === q && !found.cards.length && <p className="text-[color:var(--t-muted)]">No open tasks on other boards match.</p>}
        </div>
      </div>
    </Sheet>
  );
}

/** The projects something is linked to, by name. Projects this person can't see are left out. */
export function useProjects(ids: string[] | undefined): Board[] {
  const { board } = useTasks();
  return (ids ?? []).flatMap((id) => board(id) ?? []);
}

/** From the other side: put a group or a task on a project. `via` are projects a task is on through its group. */
export function ProjectPicker({ b, name, group, task, on, via = [], onClose }: { b: Board; name: string; group?: string; task?: string; on: string[]; via?: string[]; onClose: () => void }) {
  const { boot, run } = useTasks();
  const [busy, setBusy] = useState(false);
  const list = boot.boards.filter((p) => p.kind === "project" && p.id !== b.id && (!p.archived || on.includes(p.id)));
  const flip = async (p: Board) => {
    setBusy(true);
    await run("tsk_link", { p_project: p.id, ...(group ? { p_group: group } : { p_task: task }), p_on: !on.includes(p.id) });
    setBusy(false);
  };
  return (
    <Sheet title={`Projects for ${name}`} onClose={onClose}>
      <div className="grid gap-3 text-sm">
        <p className="text-[color:var(--t-muted)]">It stays on {b.name} and shows on the project too.</p>
        {list.length ? (
          <div className="rounded-xl border border-[color:var(--p-border)]">
            {list.map((p) => (
              <label key={p.id} className={row}>
                <input type="checkbox" className="size-4 shrink-0 accent-[#15803d]" checked={on.includes(p.id) || via.includes(p.id)} disabled={busy || via.includes(p.id) || !(p.manages || b.manages)} onChange={() => flip(p)} />
                {dot(p.color)}<span className="min-w-0 flex-1 break-words font-semibold">{p.name}</span>{via.includes(p.id) && <span className="text-xs text-[color:var(--t-muted)]">with its group</span>}
              </label>
            ))}
          </div>
        ) : <p>No projects yet. Make one under Boards.</p>}
      </div>
    </Sheet>
  );
}

export const ProjectChip = ({ p }: { p: Board }) => <Link href={boardHref(p.slug)} title={`On the ${p.name} project`} className="tsk-tint relative z-10 inline-block max-w-[11rem] truncate rounded-[10px] px-2 py-0.5 text-[11px] font-semibold no-underline hover:underline" style={tint(p.color)}>◆ {p.name}</Link>;
