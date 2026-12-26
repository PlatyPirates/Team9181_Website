"use client";
// Dashboard, Match plan and Picklist. They share one copy of the event's data, which the offline app uses too.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { errMsg, rpc } from "@/lib/inventory-client";
import type { Strategy } from "@/lib/scouting-metrics";
import { Dashboard } from "@/components/scouting/Dashboard";
import { PickPage } from "@/components/scouting/PickBoard";
import { PlanPage } from "@/components/scouting/PlanBoard";
import { DeskProvider } from "@/components/scouting/strategy";
import { card, inputBase, muted } from "./ui";
import { Page, useScouting } from "./shell";

/** The whole event is a big answer, so a burst of new entries loads it once, not once each. */
const GAP = 15_000;
export function useStrategy(id: string | null) {
  const { version } = useScouting();
  const [got, setGot] = useState<{ id: string; s: Strategy } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const last = useRef({ id: "", at: 0 });
  const reload = useCallback(async () => {
    if (!id) return;
    last.current = { id, at: Date.now() };
    try { const s = await rpc<Strategy>("sct_strategy", { p_event: id }); if (last.current.id === id) { setGot({ id, s }); setErr(null); } } catch (e) { setErr(errMsg(e)); }
  }, [id]);
  useEffect(() => {
    const wait = last.current.id === id ? Math.max(0, last.current.at + GAP - Date.now()) : 0, t = setTimeout(reload, wait);
    return () => clearTimeout(t);
  }, [id, version, reload]);
  return { s: got && got.id === id ? got.s : null, err, reload };
}

function Host({ title, sub, need, children }: { title: string; sub: string; need: "see_data" | "picklist"; children: ReactNode }) {
  const { boot, can } = useScouting();
  const [picked, setPicked] = useState<string | null>(null);
  const ev = boot.events.find((e) => e.id === picked) ?? boot.events[0], { s, err } = useStrategy(ev && can("see_data") ? ev.id : null);
  return (
    <Page title={title} sub={sub} need={need} actions={boot.events.length > 1 ? <select aria-label="Event" className={`${inputBase} max-w-full`} value={ev?.id} onChange={(e) => setPicked(e.target.value)}>{boot.events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select> : undefined}>
      {err && <p role="alert" className="text-[color:var(--p-error-text)]">{err}</p>}
      {!ev ? <p className={`${card} p-4 text-sm ${muted}`}>This fills in once an event is set up.</p> : s ? <DeskProvider key={s.event.id} s={s}>{children}</DeskProvider> : !err && <p className={muted}>Loading…</p>}
    </Page>
  );
}

export const DashboardPage = () => <Host title="Dashboard" need="see_data" sub="How the event is going, from what our scouts send. It updates by itself."><Dashboard /></Host>;
export const MatchPlanPage = () => <Host title="Match plan" need="see_data" sub="Get ready for a match: what every robot does, and a whiteboard. With no signal, open it in the scouting app under Strategy."><PlanPage /></Host>;
export const PicklistPage = () => <Host title="Picklist" need="picklist" sub="Who we'd pick for our alliance. With no signal, open it in the scouting app under Strategy."><PickPage /></Host>;
