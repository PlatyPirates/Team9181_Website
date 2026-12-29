"use client";
// What the Calendar app keeps on the device: who's using it, and about eight months of events, loaded in one go. That's why
// it opens and swipes without waiting, and still shows the calendar with no connection.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DateTime } from "luxon";
import { live, type Feeds, type PayDue, type TaskDue, type TrainingDue } from "@/app/portal/calendar/feeds";
import { CAL_TZ, type CalendarContext, type GridEvent } from "@/lib/calendar/types";
import { dropKept, keep, kept } from "@/lib/calendar/kept";

interface Copy { from: number; to: number; at: number; events: GridEvent[]; training: TrainingDue[]; tasks: TaskDue[]; /** Not in copies kept before 0110. */ pays?: PayDue[] }
const day = (ms: number) => DateTime.fromMillis(ms).setZone(CAL_TZ).toFormat("yyyy-MM-dd");
const span = () => {
  const m = DateTime.now().setZone(CAL_TZ).startOf("month");
  return { from: m.minus({ months: 1, days: 7 }).toMillis(), to: m.plus({ months: 7, days: 7 }).toMillis() };
};

export type Me = { is: "loading" } | { is: "out" } | { is: "setup" } | { is: "broken"; why: string } | { is: "in"; ctx: CalendarContext; /** Changes when what we knew about the member did. */ key: number };

/** The member and their settings: last time's right away, then fresh ones. */
export function useMe() {
  const [me, setMe] = useState<Me>({ is: "loading" });
  const load = useCallback(async () => {
    const had = kept<CalendarContext>("me");
    try {
      const r = await fetch("/api/calendar/context", { cache: "no-store" });
      const json = await r.json();
      if (r.status === 401) { dropKept(); return setMe({ is: "out" }); }
      if (r.status === 403 && json.setup) return setMe({ is: "setup" });
      if (!r.ok) throw new Error(json.error);
      const ctx = json as CalendarContext;
      if (had && had.me.id !== ctx.me.id) dropKept(); // someone else signed in here
      keep("me", ctx);
      setMe((m) => (m.is === "in" && JSON.stringify(m.ctx) === JSON.stringify(ctx) ? m : { is: "in", ctx, key: m.is === "in" ? m.key + 1 : 0 }));
    } catch (e) {
      setMe((m) => (m.is === "in" ? m : { is: "broken", why: navigator.onLine && e instanceof Error && !/fetch|network|load failed/i.test(e.message) ? e.message : "No connection. Open the app once while you're online, and after that it works offline too." }));
    }
  }, []);
  useEffect(() => {
    void Promise.resolve().then(() => {
      const had = kept<CalendarContext>("me");
      if (had) setMe({ is: "in", ctx: had, key: 0 });
      return load();
    });
  }, [load]);
  return { me, load };
}

export interface CalStore { feeds: Feeds; /** Goes up when there's something new to draw. */ version: number; at: number | null; offline: boolean; busy: boolean; reload: () => Promise<void> }

export function useCalStore(): CalStore {
  const copy = useRef<Copy | null>(null);
  const loading = useRef<Promise<void> | null>(null);
  const [state, setState] = useState<{ version: number; at: number | null; offline: boolean; busy: boolean }>({ version: 0, at: null, offline: false, busy: false });

  const get = useCallback(async () => {
    const { from, to } = span();
    setState((s) => ({ ...s, busy: true }));
    try {
      const [events, training, tasks, pays] = await Promise.all([
        live.events(new Date(from).toISOString(), new Date(to).toISOString()),
        live.training(day(from), day(to)).catch(() => copy.current?.training ?? []),
        live.tasks(day(from), day(to)).catch(() => copy.current?.tasks ?? []),
        live.pays(day(from), day(to)).catch(() => copy.current?.pays ?? []),
      ]);
      copy.current = { from, to, at: Date.now(), events, training, tasks, pays };
      keep("events", copy.current);
      setState((s) => ({ version: s.version + 1, at: copy.current!.at, offline: false, busy: false }));
    } catch {
      setState((s) => ({ ...s, offline: true, busy: false }));
    }
  }, []);
  /** One at a time. A change made while one runs is in the next. */
  const reload = useCallback(async () => {
    if (loading.current) await loading.current;
    loading.current ??= get().finally(() => { loading.current = null; });
    return loading.current;
  }, [get]);

  useEffect(() => {
    void Promise.resolve().then(() => {
      const had = kept<Copy>("events");
      if (had) { copy.current = had; setState((s) => ({ ...s, version: s.version + 1, at: had.at })); }
      return reload();
    });
    const back = () => { if (document.visibilityState === "visible" && Date.now() - (copy.current?.at ?? 0) > 60_000) void reload(); };
    const off = () => setState((s) => ({ ...s, offline: true }));
    const on = () => void reload();
    document.addEventListener("visibilitychange", back);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { document.removeEventListener("visibilitychange", back); window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, [reload]);

  // "Back online" often comes a moment before the connection works, so keep trying, less and less often.
  const tries = useRef(0);
  const { offline, busy } = state;
  useEffect(() => {
    if (!offline) { tries.current = 0; return; }
    if (busy) return;
    const t = setTimeout(() => { if (navigator.onLine && document.visibilityState === "visible") { tries.current++; void reload(); } else setState((s) => ({ ...s })); }, [2, 5, 15, 30][tries.current] * 1000 || 60_000);
    return () => clearTimeout(t);
  }, [offline, busy, reload, state]);

  const feeds = useMemo<Feeds>(() => {
    const has = (a: number, b: number) => copy.current && a >= copy.current.from && b <= copy.current.to;
    const ms = (d: string) => DateTime.fromISO(d, { zone: CAL_TZ }).toMillis();
    return {
      // Before the first load there's nothing to show, and the new version draws it. Months further away are asked for.
      events: async (s, e) => (!copy.current || has(Date.parse(s), Date.parse(e)) ? copy.current?.events ?? [] : live.events(s, e).catch(() => { throw new Error("That far away isn't saved on this device. Connect to see it."); })),
      training: async (s, e) => (!copy.current || has(ms(s), ms(e)) ? copy.current?.training ?? [] : live.training(s, e)),
      tasks: async (s, e) => (!copy.current || has(ms(s), ms(e)) ? copy.current?.tasks ?? [] : live.tasks(s, e)),
      pays: async (s, e) => (!copy.current || has(ms(s), ms(e)) ? copy.current?.pays ?? [] : live.pays(s, e)),
    };
  }, []);
  return useMemo(() => ({ feeds, reload, ...state }), [feeds, reload, state]);
}
