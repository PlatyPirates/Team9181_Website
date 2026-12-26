"use client";
// Everything the offline app knows: who's using it, the event it downloaded, and the entries on this device.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Answers, Bundle, Entry, Pt } from "@/lib/scouting";
import { otherSide } from "@/lib/scouting";
import * as store from "@/lib/scouting-store";
import type { Identity, Kept } from "@/lib/scouting-store";
import { pingOfficial } from "@/lib/official-ping";
import { warm, type Offline } from "./offline";

export interface Draft {
  kind: Entry["kind"];
  match: string | null;
  team: number | null;
  station: string | null;
  scout: [id: string | null, name: string];
  a: Answers;
  /** Alliance notes only, by team. */
  notes?: Record<string, { rank?: number; note?: string }>;
  step: number;
  /** When the scout tapped Start match (ms). */
  clock?: number;
  replaces: string | null;
  practice?: boolean;
}
export interface Prefs { station: string | null; scout: [id: string, name: string] | null; flip: boolean }

interface Scout {
  who: Identity | null;
  bundle: Bundle | null;
  kept: Kept[];
  photos: number;
  prefs: Prefs;
  setPrefs: (p: Partial<Prefs>) => void;
  draft: Draft | null;
  setDraft: (d: Draft | null) => void;
  /** The form is on screen. A draft from last time waits behind a "continue" button. */
  open: boolean;
  setOpen: (o: boolean) => void;
  /** Starts a form and shows it. */
  begin: (d: Draft) => void;
  online: boolean;
  /** Why sending isn't working, if it isn't. */
  problem: { text: string; signIn?: boolean } | null;
  /** Robots the portal has, by match. */
  coverage: Record<string, string[]>;
  offline: Offline | null;
  name: [id: string | null, name: string] | null;
  pair: (code: string) => Promise<void>;
  forget: () => Promise<void>;
  /** Gets the newest event and sends what's waiting. */
  sync: () => Promise<void>;
  busy: boolean;
  reload: () => Promise<void>;
  takeBundle: (b: Omit<Bundle, "hash">) => Promise<void>;
  /** Where this team usually starts, on alliance `side`. */
  usual: (team: number | null, side: "r" | "b") => Pt | null;
}
const C = createContext<Scout | null>(null);
export const useScout = () => { const v = useContext(C); if (!v) throw new Error("useScout outside ScoutProvider"); return v; };

const why = (e: unknown) => (e instanceof store.SignInNeeded ? { text: e.message, signIn: true }
  : e instanceof Error && !/offline|fetch|network|load failed|abort|timed? ?out/i.test(`${e.name} ${e.message}`) ? { text: e.message } : null);

export function ScoutProvider({ children, loading }: { children: ReactNode; loading: ReactNode }) {
  const [loaded, setLoaded] = useState(false);
  const [broken, setBroken] = useState<string | null>(null);
  const [who, setWho] = useState<Identity | null>(null);
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [kept, setKept] = useState<Kept[]>([]);
  const [photos, setPhotos] = useState(0);
  const [prefs, putPrefs] = useState<Prefs>({ station: null, scout: null, flip: false });
  const [draft, putDraft] = useState<Draft | null>(null);
  const [open, setOpen] = useState(false);
  const [online, setOnline] = useState(true);
  const [problem, setProblem] = useState<Scout["problem"]>(null);
  const [coverage, setCoverage] = useState<Record<string, string[]>>({});
  const [offline, setOffline] = useState<Offline | null>(null);
  const [busy, setBusy] = useState(false);
  const live = useRef({ who, bundle });
  useEffect(() => { live.current = { who, bundle }; }, [who, bundle]);

  const reload = useCallback(async () => {
    const [es, ps] = await Promise.all([store.allEntries(), store.allPhotos()]);
    // What the portal has had for two weeks doesn't need to stay here.
    const old = es.filter((k) => k.state === "sent" && k.e.at < Date.now() - 14 * 864e5).map((k) => k.id);
    if (old.length) await store.dropEntries(old);
    setKept(es.filter((k) => !old.includes(k.id)).sort((x, y) => y.e.at - x.e.at));
    setPhotos(ps.length);
  }, []);

  const running = useRef(false);
  const sync = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      let me = live.current.who;
      if (!me && !(await store.signedIn())) return;
      const r = await store.fetchBundle(me, live.current.bundle?.hash ?? null);
      me = r.who;
      setOnline(true); setProblem(null);
      if (me) { live.current.who = me; setWho(me); await store.set("who", me); }
      if (r.bundle !== undefined) { live.current.bundle = r.bundle; setBundle(r.bundle); await store.set("bundle", r.bundle); }
      if (me) { const got = await store.send(me); setCoverage((c) => ({ ...c, ...got })); }
      pingOfficial(live.current.bundle?.event);
    } catch (e) {
      const p = why(e);
      setProblem(p);
      if (!p) setOnline(false);
    } finally {
      running.current = false;
      setBusy(false);
      await reload().catch(() => {});
    }
  }, [reload]);

  // Start from what's on the device; the network only adds to it.
  useEffect(() => {
    let on = true;
    (async () => {
      const [w, b, p, d] = await Promise.all([store.get<Identity>("who"), store.get<Bundle>("bundle"), store.get<Prefs>("prefs"), store.get<Draft>("draft")]);
      if (!on) return;
      setWho(w ?? null); setBundle(b ?? null); if (p) putPrefs(p); putDraft(d ?? null);
      live.current = { who: w ?? null, bundle: b ?? null };
      await reload();
      setOnline(navigator.onLine);
      setLoaded(true);
      if (navigator.onLine) await sync();
      setOffline(await warm());
    })().catch((e) => { if (on) setBroken(e instanceof Error ? e.message : "This browser can't store anything."); });
    return () => { on = false; };
  }, [reload, sync]);

  useEffect(() => {
    const up = () => { setOnline(true); sync(); };
    const down = () => setOnline(false);
    const seen = () => { if (document.visibilityState === "visible" && navigator.onLine) sync(); };
    window.addEventListener("online", up); window.addEventListener("offline", down); document.addEventListener("visibilitychange", seen);
    const t = setInterval(() => { if (navigator.onLine && document.visibilityState === "visible") sync(); }, 60_000);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); document.removeEventListener("visibilitychange", seen); clearInterval(t); };
  }, [sync]);

  const setPrefs = useCallback((p: Partial<Prefs>) => putPrefs((o) => { const n = { ...o, ...p }; store.set("prefs", n).catch(() => {}); return n; }), []);
  // Written on every tap, so closing the app or a dead battery loses nothing.
  const setDraft = useCallback((d: Draft | null) => {
    putDraft(d);
    (d ? store.set("draft", d) : store.drop("draft")).catch((e) => setBroken(`Can't save on this device: ${e instanceof Error ? e.message : e}`));
  }, []);

  const value = useMemo<Scout>(() => ({
    who, bundle, kept, photos, prefs, setPrefs, draft, setDraft, open, setOpen, begin: (d) => { setDraft(d); setOpen(true); window.scrollTo(0, 0); }, online, problem, coverage, offline, busy, sync, reload,
    name: who?.mode === "member" ? [who.id, who.name] : prefs.scout,
    pair: async (code) => { const w = await store.pairTablet(code); live.current.who = w; setWho(w); await store.set("who", w); await sync(); },
    forget: async () => { await Promise.all([store.drop("who"), store.drop("strategy")]); live.current.who = null; setWho(null); setProblem(null); },
    takeBundle: async (b) => {
      const cur = live.current.bundle;
      // The code leaves out the field picture; keep ours if it's the same season pack.
      const pic = cur?.pack && b.pack && cur.pack.id === b.pack.id ? cur.pack.data.field.image : null;
      const n: Bundle = { ...b, hash: "qr", pack: b.pack && { ...b.pack, data: { ...b.pack.data, field: { ...b.pack.data.field, image: pic } } } };
      live.current.bundle = n; setBundle(n); await store.set("bundle", n);
    },
    usual: (team, side) => {
      const pack = bundle?.pack?.data, id = pack?.match.start.find((q) => q.type === "spot")?.id;
      const e = team && id ? kept.find((k) => k.e.kind === "match" && k.e.team === team && Array.isArray(k.e.data[id]))?.e : undefined;
      if (!e || !id) return null;
      const at = e.data[id] as Pt;
      return e.station?.[0] === side ? at : otherSide(at, pack!.field.turn);
    },
  }), [who, bundle, kept, photos, prefs, setPrefs, draft, setDraft, open, online, problem, coverage, offline, busy, sync, reload]);

  if (broken) return <div className="p-6"><p role="alert" className="text-lg">{broken}</p><p>Private browsing can&apos;t store scouting data. Open this page in a normal window.</p></div>;
  if (!loaded) return <>{loading}</>;
  return <C.Provider value={value}>{children}</C.Provider>;
}
