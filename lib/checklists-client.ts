"use client";
// Browser data layer for Checklists: pages call the chk_* functions in Supabase directly. Only sending
// alerts goes through the website (/api/checklists/notify).
import { useCallback, useEffect, useRef, useState } from "react";
import { errMsg, rpc, sb } from "@/lib/inventory-client";

export { errMsg, rpc, sb };
export const offline = (e: unknown) => /fetch|network|load failed/i.test(e instanceof Error ? e.message : String(e));
export const sendAlerts = () => { fetch("/api/checklists/notify", { method: "POST", keepalive: true }).catch(() => {}); };

/** Run a change, then have the website send any alerts it caused. */
export async function change<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  let r: T;
  try { r = await rpc<T>(fn, args); } catch (e) { throw offline(e) ? new Error("No connection. That change wasn't saved; try again.") : e; }
  if (((r as { alerts?: number } | null)?.alerts ?? 0) > 0) sendAlerts();
  return r;
}

/** Calls onPing when any list changes, when the tab comes back or the connection does, and every minute if live updates are down. */
export function useChkPing(onPing: () => void, onLive?: (live: boolean) => void) {
  const cb = useRef(onPing), lv = useRef(onLive);
  useEffect(() => { cb.current = onPing; lv.current = onLive; }, [onPing, onLive]);
  useEffect(() => {
    const client = sb();
    let live = false;
    let t: ReturnType<typeof setTimeout> | null = null;
    const fire = () => {
      if (document.visibilityState !== "visible") return;
      if (t) clearTimeout(t);
      t = setTimeout(() => cb.current(), 400);
    };
    const ch = client.channel("checklists").on("broadcast", { event: "changed" }, fire).subscribe((s) => {
      const now = s === "SUBSCRIBED";
      // Anything that changed while it was down was missed.
      if (now && !live) fire();
      live = now;
      lv.current?.(now);
    });
    const poll = setInterval(() => { if (!live) fire(); }, 60_000);
    document.addEventListener("visibilitychange", fire);
    window.addEventListener("online", fire);
    return () => {
      if (t) clearTimeout(t);
      clearInterval(poll);
      document.removeEventListener("visibilitychange", fire);
      window.removeEventListener("online", fire);
      client.removeChannel(ch);
    };
  }, []);
}

// ---------------------------------------------------------------- last copy of each page, per person
const PREFIX = "chk1:";
export function readCache<T>(uid: string, key: string): T | null {
  try { const raw = localStorage.getItem(`${PREFIX}${uid}:${key}`); return raw ? (JSON.parse(raw) as T) : null; } catch { return null; }
}
export function writeCache(uid: string, key: string, v: unknown) {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX) && !k.startsWith(`${PREFIX}${uid}:`)) localStorage.removeItem(k);
    localStorage.setItem(`${PREFIX}${uid}:${key}`, JSON.stringify(v));
  } catch { /* storage full or off */ }
}

/** Shows the last copy at once, then the current one. `asOf` is when the copy on screen was asked for. */
export function useData<T>(uid: string, key: string, load: () => Promise<T>, version: number) {
  const [state, setState] = useState<{ key: string; data: T | null; error: string | null; fresh: boolean; asOf: number }>({ key, data: null, error: null, fresh: false, asOf: 0 });
  const loader = useRef(load);
  useEffect(() => { loader.current = load; }, [load]);
  const seq = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++seq.current, asOf = performance.now();
    try {
      const data = await loader.current();
      if (mine !== seq.current) return;
      setState({ key, data, error: null, fresh: true, asOf });
      if (data != null) writeCache(uid, key, data);
    } catch (e) {
      if (mine !== seq.current) return;
      setState((s) => ({ key, data: s.key === key ? s.data : null, error: offline(e) ? null : errMsg(e), fresh: !offline(e), asOf: s.asOf }));
    }
  }, [uid, key]);
  useEffect(() => {
    Promise.resolve().then(() => {
      setState((s) => (s.key === key && s.data ? s : { key, data: readCache<T>(uid, key), error: null, fresh: false, asOf: 0 }));
      reload();
    });
  }, [uid, key, version, reload]);
  const now = state.key === key ? state : { data: null, error: null, fresh: false, asOf: 0 };
  return { data: now.data, error: now.error, fresh: now.fresh, asOf: now.asOf, reload };
}
