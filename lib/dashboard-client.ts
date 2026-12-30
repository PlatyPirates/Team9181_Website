"use client";
// Browser data layer for the dashboards: one call to Supabase opens a page (dash_open), so looking at it costs Vercel nothing.
// Only sending phone and email alerts goes through the website (/api/dashboard/alerts).
import { useCallback, useEffect, useRef, useState } from "react";
import { errMsg, rpc, sb } from "@/lib/inventory-client";
import { dropPages, keepPage, keptPage } from "@/lib/dashboard-kept";
import { layoutOf, teamLayout, type Item, type Loaded, type TeamPages } from "@/lib/dashboard";

export { errMsg, rpc };
const EVERY = 5 * 60_000;

/** Has the website send what the database queued: timers, countdowns and urgent announcements. */
export const sendAlerts = () => { fetch("/api/dashboard/alerts", { method: "POST", keepalive: true }).catch(() => {}); };

// One live channel per topic, shared by everything on the page that listens to it.
type Ears = Set<(event: string) => void>;
const hubs = new Map<string, { ch: ReturnType<ReturnType<typeof sb>["channel"]>; ears: Ears }>();
/** Calls back when the database says something changed. The message has no data in it, only what kind of change it was. */
export function usePing(topic: "dashboard" | "scouting", on: boolean, cb: (event: string) => void) {
  const f = useRef(cb);
  useEffect(() => { f.current = cb; }, [cb]);
  useEffect(() => {
    if (!on) return;
    let hub = hubs.get(topic);
    if (!hub) {
      const ears: Ears = new Set(), tell = (event: string) => () => ears.forEach((e) => e(event));
      let ch = sb().channel(topic);
      for (const event of topic === "dashboard" ? ["changed", "polls", "shouts"] : ["changed"]) ch = ch.on("broadcast", { event }, tell(event));
      hub = { ch: ch.subscribe(), ears };
      hubs.set(topic, hub);
    }
    const mine = hub, ear = (e: string) => f.current(e);
    mine.ears.add(ear);
    return () => { mine.ears.delete(ear); if (!mine.ears.size) { hubs.delete(topic); sb().removeChannel(mine.ch); } };
  }, [topic, on]);
}

export interface Page extends Loaded {
  /** Server clock minus this device's clock, so everyone's timers end together. */
  skew: number;
  /** The copy from this device, until the database answers. It may be out of date, so nothing may be saved on top of it. */
  old?: boolean;
}
/** When each page was last loaded since this tab opened, so opening it again within a minute doesn't ask again. */
const loadedAt = new Map<string, number>(), JUST_NOW = 60_000;

/**
 * One dashboard and its data. Reloads every 5 minutes while it's on screen (`on`) and the tab is visible, and when either comes back
 * after that long. It starts with the copy kept on this device, if there is one. The Team Dashboard also reloads when someone ticks something, starts a timer or publishes.
 */
export function usePage(team: boolean, on: boolean, me: string) {
  const id = `${me}|${team}`;
  const [first] = useState(() => {
    const c = keptPage(me, team), at = loadedAt.get(id) ?? 0, recent = Date.now() - at < JUST_NOW;
    return { page: c && { ...c.page, old: !recent }, at: c && recent ? at : 0, kept: c?.at ?? 0 };
  });
  const [page, setPage] = useState<Page | null>(first.page);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0), last = useRef(first.at), kept = useRef(first.kept);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const at = Date.now();
      const r = await rpc<Loaded | null>("dash_open", { p_team: team });
      if (mine !== seq.current) return;
      if (!r) { dropPages(); setPage(null); setError("Sign in again to see your dashboard."); return; }
      last.current = Date.now();
      loadedAt.set(id, last.current);
      // Half the round trip is close enough to when the server read its clock.
      setPage((old) => ({ ...r, data: { ...(old?.data ?? {}), ...r.data }, skew: Date.parse(r.now) - (at + (Date.now() - at) / 2) }));
      setError(null);
    } catch (e) {
      if (mine === seq.current) setError(/dash_open/.test(errMsg(e)) ? "The dashboard isn't set up yet. A Lead needs to run migrations 0097 and 0098 in Supabase." : errMsg(e));
    }
  }, [team, id]);

  useEffect(() => { if (page && !page.old) kept.current = keepPage(me, team, page); }, [page, me, team]);
  useEffect(() => {
    if (!on) return;
    // The same dashboard was open somewhere else in the portal since: go on from there.
    const c = keptPage(me, team), at = loadedAt.get(id) ?? 0;
    if (c && c.at > kept.current && at > last.current) { kept.current = c.at; last.current = at; setPage(c.page); }
    const due = () => { if (document.visibilityState === "visible" && Date.now() - last.current >= EVERY) load(); };
    due();
    const t = setInterval(due, 30_000);
    document.addEventListener("visibilitychange", due);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", due); };
  }, [on, load, me, team, id]);

  // Spread out a little, so a whole team's screens don't all ask in the same instant.
  const wait = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(wait.current), []);
  const bits = useRef<{ want: Set<string>; t?: ReturnType<typeof setTimeout> }>({ want: new Set() }), needRef = useRef<(k: string[], again?: boolean) => Promise<void>>(async () => {});
  useEffect(() => { const b = bits.current; return () => clearTimeout(b.t); }, []);
  usePing("dashboard", on, (event) => {
    if (event === "changed") {
      if (!team) return;
      clearTimeout(wait.current);
      wait.current = setTimeout(() => { if (document.visibilityState === "visible") load(); else last.current = 0; }, 200 + Math.random() * 600);
      return;
    }
    // Votes come in bursts: the first one starts a short wait, and the answer covers the rest.
    const b = bits.current;
    b.want.add(event);
    b.t ??= setTimeout(() => { b.t = undefined; const k = [...b.want]; b.want.clear(); needRef.current(k, true); }, 500 + Math.random() * 900);
  });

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
  useEffect(() => { needRef.current = async (k, again) => { const have = k.filter((x) => data && x in data); if (have.length) await need(have, again); }; }, [need, data]);

  return { page, setPage, error, load, need };
}

export const saveMine = (items: Item[] | null) => rpc<string>("dash_save", { p_layout: items && layoutOf(items) });
export const publishTeam = (p: TeamPages, base: number) => rpc<number>("dash_publish", { p_layout: teamLayout(p), p_base: base });

/** The parts of a page that send alerts, to tell whether a save changed any. */
export const alertPart = (items: Item[]) => JSON.stringify(items.flatMap((i): unknown[] =>
  i.type === "cd" ? [[i.id, i.cfg.title, i.cfg.at, i.cfg.event, i.cfg.occ, i.cfg.phone, i.cfg.email]]
    : i.type === "timer" ? [i.id] : i.type === "match" ? [[i.id, i.cfg.phone]] : i.type === "news" ? [[i.id, i.cfg.text, i.cfg.urgent]]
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
