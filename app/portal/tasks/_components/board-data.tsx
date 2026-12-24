"use client";
// What's on one board, and moving things around on it. The change shows at once; the database answers after.
import { useMemo } from "react";
import { sortCards, tsk, type Card, type Label, type Status } from "@/lib/tasks";
import { rpc, useList } from "@/lib/tasks-client";
import type { Place } from "./Groups";
import { useTasks } from "./shell";

export interface BoardData { id: string; labels: Label[]; closed: number; older: Record<string, number>; cards: Card[]; /** Tasks a project shows from other boards. */ linked?: Card[]; linked_older?: Record<string, number> }
const onCards = (d: BoardData, f: (list: Card[]) => Card[]): BoardData => ({ ...d, cards: f(d.cards), linked: d.linked && f(d.linked) });

export function useBoardData(slug: string) {
  const { uid, version, board, run } = useTasks();
  const { data, error, fresh, set } = useList<BoardData | null>(uid, `b:${slug}`, () => rpc("tsk_board", { p_slug: slug }), version);
  const far = data?.linked ?? [], everything = [...(data?.cards ?? []), ...far];

  const move = (c: Card, s: Status, next: string | null = null) => {
    // Each board keeps its own order.
    const before = next && everything.find((x) => x.id === next)?.board === c.board ? next : null;
    set((d) => {
      if (!d) return d;
      const col = sortCards([...d.cards, ...(d.linked ?? [])].filter((x) => x.board === c.board && x.status === s.id && x.id !== c.id), "board");
      const i = before ? col.findIndex((x) => x.id === before) : -1;
      const pos = i < 0 ? (col.at(-1)?.pos ?? 0) + 1024 : ((col[i - 1]?.pos ?? col[i]!.pos - 2048) + col[i]!.pos) / 2;
      return onCards(d, (l) => l.map((x) => (x.id === c.id ? { ...x, status: s.id, pos, closed_at: s.kind === "done" ? x.closed_at ?? new Date().toISOString() : null } : x)));
    });
    run("tsk_move", { p_task: c.id, p_status: s.id, p_before: before }, s.id === c.status ? undefined : `${tsk(c.n)} moved to ${s.name}.`);
  };
  const patch = useMemo(() => (id: string, p: Partial<Card>) => set((d) => d && onCards(d, (l) => l.map((x) => (x.id === id ? { ...x, ...p } : x)))), [set]);
  /** Into another group, under another task, or just higher or lower. Its subtasks come along. */
  const place = (c: Card, to: Place) => {
    const group = to.parent ? everything.find((x) => x.id === to.parent)?.group ?? null : to.group;
    set((d) => {
      if (!d) return d;
      const all = [...d.cards, ...(d.linked ?? [])];
      const line = all.filter((x) => x.board === c.board && x.id !== c.id && x.parent === to.parent && (to.parent || x.group === group)).sort((a, z) => a.rank - z.rank);
      const i = to.before ? line.findIndex((x) => x.id === to.before) : -1;
      const rank = i < 0 ? (line.at(-1)?.rank ?? 0) + 1024 : ((line[i - 1]?.rank ?? line[i]!.rank - 2048) + line[i]!.rank) / 2;
      const tree = new Set([c.id]);
      for (let n = 0; n < 2; n++) for (const x of all) if (x.parent && tree.has(x.parent)) tree.add(x.id);
      return onCards(d, (l) => l.map((x) => (x.id === c.id ? { ...x, parent: to.parent, group, rank } : tree.has(x.id) ? { ...x, group } : x)));
    });
    const up = everything.find((x) => x.id === to.parent);
    run("tsk_place", { p_task: c.id, p_group: to.group, p_parent: to.parent, p_before: to.before },
      to.parent !== c.parent ? (up ? `${tsk(c.n)} is now part of ${up.title}.` : `${tsk(c.n)} is a main task now.`) : group !== c.group ? `${tsk(c.n)} moved to ${board(c.board)?.groups.find((g) => g.id === group)?.name ?? "no group"}.` : undefined);
  };
  return { data, error, fresh, far, patch, move, place };
}
