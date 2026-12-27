"use client";
// Browser data layer for the dashboards: one call to Supabase opens a page (dash_load), so looking at it costs Vercel nothing.
// Only sending phone and email alerts goes through the website (/api/dashboard/alerts).
import { useCallback, useEffect, useRef, useState } from "react";
import { errMsg, rpc, sb } from "@/lib/inventory-client";
import { layoutOf, type Item, type Loaded } from "@/lib/dashboard";

export { errMsg, rpc };
const EVERY = 5 * 60_000;

/** Has the website send what the database queued: timers, countdowns and urgent announcements. */
export const sendAlerts = () => { fetch("/api/dashboard/alerts", { method: "POST", keepalive: true }).catch(() => {}); };

export interface Page extends Loaded {
  /** Server clock minus this device's clock, so everyone's timers end together. */
  skew: number;
}

/**
 * One dashboard and its data. Reloads every 5 minutes while it's on screen (`on`) and the tab is visible, and when either comes back
 * after that long. The Team Dashboard also reloads when someone ticks something, starts a timer or publishes.
 */
export function usePage(team: boolean, on: boolean) {
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0), last = useRef(0);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const at = Date.now();
      const r = await rpc<Loaded | null>("dash_load", { p_team: team });
      if (mine !== seq.current) return;
      if (!r) { setError("Sign in again to see your dashboard."); return; }
      last.current = Date.now();
      // Half the round trip is close enough to when the server read its clock.
      setPage((old) => ({ ...r, data: { ...(old?.data ?? {}), ...r.data }, skew: Date.parse(r.now) - (at + (Date.now() - at) / 2) }));
      setError(null);
    } catch (e) {
      if (mine === seq.current) setError(/dash_load/.test(errMsg(e)) ? "The dashboard isn't set up yet. A Lead needs to run migration 0097 in Supabase." : errMsg(e));
    }
  }, [team]);

  useEffect(() => {
    if (!on) return;
    const due = () => { if (document.visibilityState === "visible" && Date.now() - last.current >= EVERY) load(); };
    due();
    const t = setInterval(due, 30_000);
    document.addEventListener("visibilitychange", due);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", due); };
  }, [on, load]);

  useEffect(() => {
    if (!on || !team) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const client = sb();
    const ch = client.channel("dashboard").on("broadcast", { event: "changed" }, () => {
      clearTimeout(t);
      // Spread out a little, so a whole team's screens don't all ask in the same instant.
      t = setTimeout(() => { if (document.visibilityState === "visible") load(); else last.current = 0; }, 200 + Math.random() * 600);
    }).subscribe();
    return () => { clearTimeout(t); client.removeChannel(ch); };
  }, [on, team, load]);

  /** Data for widgets that were just added or changed. `again` also asks for what's already here. */
  const data = page?.data;
  const need = useCallback(async (want: string[], again = false) => {
    const keys = again ? want : want.filter((k) => !(data && k in data));
    if (!keys.length) return;
    try {
      const d = await rpc<Record<string, unknown>>("dash_data", { p_keys: keys });
      setPage((p) => p && { ...p, data: { ...p.data, ...d } });
    } catch { /* the next reload fills it in */ }
  }, [data]);

  return { page, setPage, error, load, need };
}

export const saveMine = (items: Item[] | null) => rpc<string>("dash_save", { p_layout: items && layoutOf(items) });
export const publishTeam = (items: Item[], base: number) => rpc<number>("dash_publish", { p_layout: layoutOf(items), p_base: base });

/** The parts of a page that send alerts, to tell whether a save changed any. */
export const alertPart = (items: Item[]) => JSON.stringify(items.flatMap((i): unknown[] =>
  i.type === "cd" ? [[i.id, i.cfg.title, i.cfg.at, i.cfg.event, i.cfg.occ, i.cfg.phone, i.cfg.email]]
    : i.type === "timer" ? [i.id] : i.type === "news" ? [[i.id, i.cfg.text, i.cfg.urgent]]
      : i.type === "custom" ? [[i.id, i.cfg.name, i.cfg.alert, i.cfg.blocks?.filter((b) => b.type === "count" || b.type === "timer")]] : []));

/** A short two-note chime, made in the browser so there's no sound file to load. */
export function chime() {
  try {
    const ctx = new AudioContext();
    [[880, 0], [1175, 0.22], [880, 0.6], [1175, 0.82]].forEach(([f, at]) => {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at!;
      o.frequency.value = f!;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.4);
    });
    setTimeout(() => ctx.close(), 1800);
  } catch { /* no sound on this device */ }
}
