"use client";
// Match plans and the picklist with no signal, for the drive team. The event's data is copied to this device each time
// Strategy is opened online, and refreshed while the app is open. Only for people who may see the data.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Strategy } from "@/lib/scouting-metrics";
import * as store from "@/lib/scouting-store";
import { DeskProvider } from "@/components/scouting/strategy";
import { PickPage } from "@/components/scouting/PickBoard";
import { PlanPage } from "@/components/scouting/PlanBoard";
import { Seg } from "@/components/portal/look";
import { useScout } from "./state";
import { Btn, muted, Note } from "./ui";

interface Copy { who: string; at: number; s: Strategy }
const Ctx = createContext<{ copy: Copy | null; get: (force?: boolean) => Promise<void>; busy: boolean; err: string | null }>({ copy: null, get: async () => {}, busy: false, err: null });

export function StrategyHost({ children }: { children: ReactNode }) {
  const { who, bundle, online } = useScout(), me = who?.mode === "member" && who.perms.includes("see_data") ? who.id : null, event = bundle?.event.id ?? null;
  const [copy, setCopy] = useState<Copy | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const at = useRef(0), going = useRef(false), wanted = useRef(false);
  useEffect(() => {
    let on = true;
    if (me && event) store.get<Copy>("strategy").then((c) => { if (on && c && c.who === me && c.s.event.id === event) { at.current = c.at; wanted.current = true; setCopy(c); } }).catch(() => {});
    return () => { on = false; };
  }, [me, event]);
  const get = useCallback(async (force = false) => {
    if (!me || !event || going.current || !navigator.onLine || (!force && Date.now() - at.current < 60_000)) return;
    going.current = true; wanted.current = true; setBusy(true);
    try { const c = { who: me, at: Date.now(), s: await store.fetchStrategy(event) }; at.current = c.at; setCopy(c); setErr(null); await store.set("strategy", c); }
    catch (e) { setErr(e instanceof store.SignInNeeded ? e.message : null); } finally { going.current = false; setBusy(false); }
  }, [me, event]);
  // Someone who has used it before gets it kept up to date.
  useEffect(() => { const go = () => { if (wanted.current) get(); }; go(); const t = setInterval(go, 120_000); return () => clearInterval(t); }, [get, online, copy?.who]);
  const mine = copy && copy.who === me && copy.s.event.id === event ? copy : null;
  // The app inside stays put when the copy first arrives, so nobody loses the form they're filling in.
  return <Ctx.Provider value={{ copy: mine, get, busy, err }}><DeskProvider s={mine?.s ?? null}>{children}</DeskProvider></Ctx.Provider>;
}

export function StrategyTab() {
  const { copy, get, busy, err } = useContext(Ctx), { online } = useScout(), [view, setView] = useState<"plan" | "picks">("plan");
  useEffect(() => { get(); }, [get]);
  return (
    <main className="mx-auto max-w-[1200px] p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {copy?.s.picks && <Seg label="Strategy" active={view} items={[{ key: "plan", label: "Match plan" }, { key: "picks", label: "Picklist" }]} onPick={(k) => setView(k as typeof view)} />}
        {copy && <span className={`text-sm ${muted}`}>✓ Kept on this device, as of {new Date(copy.at).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}</span>}
        {online && <Btn className="!min-h-0 !rounded-xl !border !py-1.5 text-sm" disabled={busy} onClick={() => get(true)}>{busy ? "Getting the newest…" : "Get the newest"}</Btn>}
      </div>
      {err && <div className="mb-4"><Note bad>{err}</Note></div>}
      {!copy ? <Note>{busy ? "Getting the event's data…" : "Open this once with a connection. After that it works anywhere."}</Note> : view === "picks" && copy.s.picks ? <PickPage /> : <PlanPage />}
    </main>
  );
}
