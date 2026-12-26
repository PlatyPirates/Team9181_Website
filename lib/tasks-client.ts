"use client";
// Browser data layer for Tasks: pages call the tsk_* functions in Supabase directly, so moving a
// card costs Vercel nothing. Only sending alerts goes through the website (/api/tasks/notify).
import { useCallback, useEffect, useRef, useState } from "react";
import { errMsg, rpc, sb } from "@/lib/inventory-client";

export { errMsg, rpc, sb };

const offline = (e: unknown) => /fetch|network|load failed/i.test(e instanceof Error ? e.message : String(e));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Safe to send twice, so shop Wi-Fi dropping out for a moment doesn't lose the change. */
const REPEATABLE = new Set(["tsk_move", "tsk_place", "tsk_untick", "tsk_set_extra", "tsk_step", "tsk_assign", "tsk_update", "tsk_help", "tsk_help_take", "tsk_help_done", "tsk_unblock"]);

/** Run a change, then have the website send any alerts it caused. */
export async function change<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  let r: T;
  for (let i = 0; ; i++) {
    try { r = await rpc<T>(fn, args); break; } catch (e) {
      if (!offline(e)) throw e;
      if (!REPEATABLE.has(fn) || i >= 3) throw new Error("No connection. That change wasn't saved; try again.");
      await wait(1500 * 2 ** i);
    }
  }
  const alerts = typeof r === "number" ? r : (r as { alerts?: number } | null)?.alerts ?? 0;
  if (alerts > 0) fetch("/api/tasks/notify", { method: "POST", keepalive: true }).catch(() => {});
  return r;
}

// ---------------------------------------------------------------- "something changed" pings (no data in them)
/** Calls onPing when any task changes, when the tab comes back, and every 60 s if Realtime is down. */
export function useTaskPing(onPing: () => void) {
  const cb = useRef(onPing);
  useEffect(() => { cb.current = onPing; }, [onPing]);
  useEffect(() => {
    const client = sb();
    let live = false;
    let t: ReturnType<typeof setTimeout> | null = null;
    const fire = () => {
      if (document.visibilityState !== "visible") return;
      if (t) clearTimeout(t);
      t = setTimeout(() => cb.current(), 500);
    };
    // Same topic for every open page; a second channel on one client needs its own name, so the provider subscribes once.
    const ch = client.channel("tasks").on("broadcast", { event: "changed" }, fire).subscribe((s) => { live = s === "SUBSCRIBED"; });
    const poll = setInterval(() => { if (!live) fire(); }, 60_000);
    document.addEventListener("visibilitychange", fire);
    return () => {
      if (t) clearTimeout(t);
      clearInterval(poll);
      document.removeEventListener("visibilitychange", fire);
      client.removeChannel(ch);
    };
  }, []);
}

// ---------------------------------------------------------------- last copy of each list, per person
const PREFIX = "tsk3:";  // goes up when what's kept changes shape
export function readCache<T>(uid: string, key: string): T | null {
  try { const raw = localStorage.getItem(`${PREFIX}${uid}:${key}`); return raw ? (JSON.parse(raw) as T) : null; } catch { return null; }
}
export function writeCache(uid: string, key: string, v: unknown) {
  try {
    // Someone else used this browser: drop their copies.
    for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX) && !k.startsWith(`${PREFIX}${uid}:`)) localStorage.removeItem(k);
    localStorage.setItem(`${PREFIX}${uid}:${key}`, JSON.stringify(v));
  } catch { /* storage full or off */ }
}

/**
 * A list that shows its last copy at once, then the current one. `version` going up reloads it.
 * `set` changes what's on screen before the database answers; the next load puts it right.
 */
export function useList<T>(uid: string, key: string, load: () => Promise<T>, version: number) {
  const [state, setState] = useState<{ key: string; data: T | null; error: string | null; fresh: boolean }>({ key, data: null, error: null, fresh: false });
  const loader = useRef(load);
  useEffect(() => { loader.current = load; }, [load]);
  const seq = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const data = await loader.current();
      if (mine !== seq.current) return;
      setState({ key, data, error: null, fresh: true });
      if (data != null) writeCache(uid, key, data);
    } catch (e) {
      if (mine !== seq.current) return;
      setState((s) => ({ key, data: s.key === key ? s.data : null, error: offline(e) ? "No connection. This is the last copy on this device." : errMsg(e), fresh: true }));
    }
  }, [uid, key]);
  useEffect(() => {
    Promise.resolve().then(() => {
      setState((s) => (s.key === key && s.data ? s : { key, data: readCache<T>(uid, key), error: null, fresh: false }));
      reload();
    });
  }, [uid, key, version, reload]);
  // A load already on its way would undo what was just changed on screen, so it's ignored.
  const set = useCallback((f: (d: T) => T) => { seq.current++; setState((s) => (s.data ? { ...s, data: f(s.data) } : s)); }, []);
  const now = state.key === key ? state : { data: null, error: null, fresh: false };
  return { data: now.data, error: now.error, fresh: now.fresh, reload, set };
}
