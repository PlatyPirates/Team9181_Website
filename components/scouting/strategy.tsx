"use client";
// Match plans and the picklist, wherever they're opened: the portal, or the offline app. A change is kept on the device
// first, then sent. With no signal it waits, and changes other people made meanwhile are merged in, not overwritten.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { eventSums, type Doc, type EventSums, type PickData, type PlanData, type Strategy } from "@/lib/scouting-metrics";
import { merge } from "@/lib/scouting-docs";
import * as store from "@/lib/scouting-store";

type Data = PlanData | PickData;
/** An edit on this device. base: what it was changed from. */
interface Edit { data: Data; base: Data | null; have: number; dirty: boolean }
export type SaveState = "saved" | "saving" | "here" | "error";

interface Desk {
  s: Strategy;
  /** Sums over every match, or each team's last few. */
  sums: EventSums;
  turn: "rotate" | "mirror";
  plan: (match: string) => PlanData | null;
  picks: PickData | null;
  /** match is null for the picklist. */
  put: (match: string | null, data: Data) => void;
  state: (match: string | null) => SaveState | null;
  problem: string | null;
}
const C = createContext<Desk | null>(null);
export const useDesk = () => { const v = useContext(C); if (!v) throw new Error("useDesk outside DeskProvider"); return v; };
export const useDeskMaybe = () => useContext(C);

const PICKS = "picks";
const keyOf = (match: string | null) => match ?? PICKS;

/** While there's no data yet (`s` is null), whatever is inside still shows. */
export function DeskProvider({ s, children }: { s: Strategy | null; children: ReactNode }) {
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [states, setStates] = useState<Record<string, SaveState>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const now = useRef<{ edits: Record<string, Edit>; s: Strategy | null }>({ edits: {}, s });
  const sending = useRef(false), timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const event = s?.event.id ?? null, place = `edits:${event}`;
  useEffect(() => { now.current.s = s; }, [s]);

  const write = useCallback((e: Record<string, Edit>) => {
    now.current.edits = e; setEdits(e);
    // Only what hasn't been sent has to survive closing the page.
    store.set(place, Object.fromEntries(Object.entries(e).filter(([, x]) => x.dirty))).catch(() => {});
  }, [place]);

  const push = useCallback(async () => {
    if (sending.current || !event) return;
    sending.current = true;
    try {
      for (let again = 0; again < 40; again++) {
        const k = Object.keys(now.current.edits).find((x) => now.current.edits[x]!.dirty);
        if (!k) break;
        const e = now.current.edits[k]!;
        setStates((o) => ({ ...o, [k]: "saving" }));
        const r = await store.saveDoc(event, k === PICKS ? null : k, e.data, e.have);
        const cur = now.current.edits[k]!;
        if (r.newer) {
          // Someone saved first: put both together and send that.
          const theirs = r.newer.data as Data;
          write({ ...now.current.edits, [k]: { data: merge(cur.base, cur.data, theirs), base: theirs, have: r.newer.version, dirty: true } });
        } else {
          // Changes made while it was on its way still have to go.
          write({ ...now.current.edits, [k]: { data: cur.data, base: e.data, have: r.version!, dirty: cur.data !== e.data } });
          if (cur.data === e.data) setStates((o) => ({ ...o, [k]: "saved" }));
        }
      }
      setProblem(null);
    } catch (x) {
      const away = x instanceof Error && /offline|fetch|network|load failed|abort|time/i.test(`${x.name} ${x.message}`);
      setProblem(away ? null : x instanceof Error ? x.message : "Couldn't save.");
      setStates((o) => Object.fromEntries(Object.entries({ ...o, ...Object.fromEntries(Object.entries(now.current.edits).filter(([, e]) => e.dirty).map(([k]) => [k, "saving" as SaveState])) }).map(([k, v]) => [k, v === "saving" ? (away ? "here" : "error") : v])));
    } finally { sending.current = false; }
  }, [event, write]);

  // What was left from last time, then a try every now and then.
  useEffect(() => {
    if (!event) return;
    let on = true;
    // Another event's changes stay in storage until it's open again.
    now.current.edits = {};
    store.get<Record<string, Edit>>(place).then((e) => { if (!on) return; now.current.edits = { ...e, ...now.current.edits }; setEdits(now.current.edits); if (e && Object.keys(e).length) push(); }).catch(() => {});
    const t = setInterval(() => { if (Object.values(now.current.edits).some((e) => e.dirty)) push(); }, 20_000);
    window.addEventListener("online", push);
    return () => { on = false; clearInterval(t); window.removeEventListener("online", push); if (timer.current) { clearTimeout(timer.current); push(); } };
  }, [event, place, push]);

  const doc = useCallback((k: string): Doc<Data> | null => ((k === PICKS ? s?.picks : s?.plans[k]) ?? null) as Doc<Data> | null, [s]);
  const get = useCallback((k: string): Data | null => { const e = edits[k], d = doc(k); return e && (e.dirty || e.have >= (d?.version ?? 0)) ? e.data : d?.data ?? null; }, [edits, doc]);
  const put = useCallback((match: string | null, data: Data) => {
    const k = keyOf(match), e = now.current.edits[k], d = (k === PICKS ? now.current.s?.picks : now.current.s?.plans[k]) as Doc<Data> | null | undefined;
    const from = e && (e.dirty || e.have >= (d?.version ?? 0)) ? { base: e.dirty ? e.base : e.data, have: e.have } : { base: d?.data ?? null, have: d?.version ?? 0 };
    write({ ...now.current.edits, [k]: { data, ...from, dirty: true } });
    setStates((o) => ({ ...o, [k]: "saving" }));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { timer.current = null; push(); }, 900);
  }, [write, push]);

  const sums = useMemo(() => (s ? eventSums(s) : null), [s]);
  const value = useMemo<Desk | null>(() => (s && sums ? { s, sums, turn: s.pack?.field.turn ?? "rotate", plan: (m) => get(m) as PlanData | null, picks: get(PICKS) as PickData | null, put, state: (m) => states[keyOf(m)] ?? null, problem } : null), [s, sums, get, put, states, problem]);
  return <C.Provider value={value}>{children}</C.Provider>;
}

/** "✓ Saved", or that it's waiting on this device. */
export function Saved({ match }: { match: string | null }) {
  const { state, problem } = useDesk();
  const st = state(match);
  if (!st) return null;
  return <span role="status" className={`text-sm font-semibold ${st === "error" ? "text-[color:var(--p-error-text)]" : st === "saved" ? "text-[#15803d] [[data-portal-theme=dark]_&]:text-[#7fc48c]" : "text-[color:var(--p-text-muted)]"}`}>
    {st === "saved" ? "✓ Saved" : st === "saving" ? "Saving…" : st === "here" ? "Saved on this device. It's sent when there's a connection." : problem ?? "Couldn't save."}</span>;
}
