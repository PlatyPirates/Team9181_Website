"use client";
import { useTasks } from "./shell";

/** Shows or hides the subtasks of every task on these boards. */
export function FoldButtons({ boards, onExpand, className = "" }: { boards: string[]; onExpand?: () => void; className?: string }) {
  const { foldAll } = useTasks();
  const cls = "min-h-8 whitespace-nowrap font-semibold text-[color:var(--p-accent)] underline-offset-2 hover:underline md:min-h-6";
  return (
    <span className={`flex items-center gap-4 text-xs ${className}`}>
      <button type="button" onClick={() => { foldAll(boards, true); onExpand?.(); }} className={cls}>Expand all tasks</button>
      <button type="button" onClick={() => foldAll(boards, false)} className={cls}>Collapse all tasks</button>
    </span>
  );
}
