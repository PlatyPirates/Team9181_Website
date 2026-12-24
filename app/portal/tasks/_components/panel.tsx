"use client";
import { useSearchParams } from "next/navigation";
import { useCallback, type ReactNode } from "react";
import TaskView from "./TaskView";

/** The task open beside the page (?task=152), so the browser's Back button closes it. */
export function usePanel(): { n: number | null; open: (n: number) => void; aside: ReactNode } {
  const sp = useSearchParams();
  const n = Number(sp.get("task")) || null;
  const go = useCallback((to: number | null) => {
    const q = new URLSearchParams(window.location.search);
    if (to) q.set("task", String(to)); else q.delete("task");
    window.history.pushState(null, "", `${window.location.pathname}${q.size ? `?${q}` : ""}`);
  }, []);
  return { n, open: go, aside: n ? <TaskView key={n} n={n} panel onClose={() => go(null)} onOpen={go} /> : null };
}
