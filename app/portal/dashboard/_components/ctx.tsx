"use client";
// What every widget on a page can reach: its data, what people did on it, and the few things it's allowed to do.
import { createContext, useContext, useEffect, useState } from "react";
import type { Button, Cfg, EventDay, Item } from "@/lib/dashboard";
import type { PollWindow } from "./PollEdit";

/** Windows a widget can open over the page. */
export type Ask = { k: "poll" | "poll-past" | "shout" } | { k: "poll-del"; id: string; name: string } | { k: "poll-win"; w: PollWindow };

export interface DashCtx {
  team: boolean;
  /** May run the team's shared timers and clear its lists. Always true on your own page. */
  runs: boolean;
  editing: boolean;
  /** On a TV nothing can be pressed. A paired one has its token here. */
  tv: string | boolean;
  event: EventDay | null;
  /** May start and close polls. */
  canPoll: boolean;
  /** Goes up when scouts send something in. */
  scouted: number;
  ask: (a: Ask) => void;
  sound: boolean;
  skew: number;
  data: Record<string, unknown>;
  state: Map<string, unknown>;
  ok: Set<string>;
  /** Saves a tick, a note or a timer. null clears it. */
  put: (widget: string, key: string, value: unknown) => Promise<boolean>;
  /** Changes a widget's settings from outside edit mode (adding to your own checklist). */
  patch: (id: string, cfg: Partial<Cfg>) => void;
  press: (b: Button, item: Item) => void;
  tickTask: (id: string, on: boolean) => Promise<string | null>;
  again: (keys: string[]) => Promise<void>;
}
const Ctx = createContext<DashCtx | null>(null);
export const DashProvider = Ctx.Provider;
export function useDash(): DashCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useDash outside a dashboard");
  return c;
}

/** The server's time, read again every `ms` while `on`. */
export function useNow(ms: number, on = true): number {
  const { skew } = useDash();
  const [t, setT] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const tick = () => { if (document.visibilityState === "visible") setT(Date.now()); };
    const first = setTimeout(tick, 0);
    const i = setInterval(tick, ms);
    document.addEventListener("visibilitychange", tick);
    return () => { clearTimeout(first); clearInterval(i); document.removeEventListener("visibilitychange", tick); };
  }, [ms, on]);
  return t + skew;
}
