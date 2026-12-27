"use client";
// Everything Pit Crew knows: who's using it, the last copy from the portal, and the changes still on this device.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";
import { useLive } from "@/components/scouting/MatchDay";
import { warm, type Offline } from "@/app/scout/_components/offline";
import { rpc, sb } from "@/lib/inventory-client";
import { dayRows, type Pit, type Row } from "@/lib/match-day";
import type { Live } from "@/lib/nexus";
import { pingOfficial } from "@/lib/official-ping";
import { applyOps, applyUses, type Change, type Crew } from "@/lib/pit-crew";
import * as store from "@/lib/crew-store";
import type { Copy, KeptOp, KeptPhoto } from "@/lib/crew-store";
import { SignInNeeded, pairTablet, signedIn } from "@/lib/scouting-store";

interface State {
  crew: Crew;
  pit: Pit | null;
  live: Live | null;
  now: number;
  rows: Row[];
  /** Our next match, and the last one we played. */
  next: Row | undefined;
  last: Row | undefined;
  token: string | null;
  /** Saves on the device right away, then sends. */
  change: (c: Change) => Promise<void>;
  addPhoto: (problem: string, blob: Blob) => Promise<void>;
  /** Changes and photos this device still has to send. */
  waiting: number;
  photos: KeptPhoto[];
  failed: { id: string; what: string; err: string }[];
  drop: (id: string) => Promise<void>;
  online: boolean;
  problem: { text: string; signIn?: boolean } | null;
  offline: Offline | null;
  sync: () => Promise<void>;
  forget: () => Promise<void>;
}
const C = createContext<State | null>(null);
export const useCrew = () => { const v = useContext(C); if (!v) throw new Error("useCrew outside CrewProvider"); return v; };

const WHAT: Record<Change["k"], string> = { add: "New problem", edit: "Edited problem", take: "Who's on it", fix: "Fixed", note: "Note", part: "Part", photo: "Photo", approve: "Accepted report", decline: "Turned down", tick: "Checklist", use: "Battery" };
const isNetwork = (e: unknown) => !(e instanceof Error) || /offline|fetch|network|load failed|abort|timed? ?out/i.test(`${e.name} ${e.message}`);

export function CrewProvider({ children, loading, Welcome }: { children: ReactNode; loading: ReactNode; Welcome: ComponentType<{ pair: (code: string) => Promise<void>; problem: string | null }> }) {
  const [copy, setCopy] = useState<Copy | null | undefined>(undefined);
  const [ops, setOps] = useState<KeptOp[]>([]);
  const [photos, setPhotos] = useState<KeptPhoto[]>([]);
  const [token, putToken] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [problem, setProblem] = useState<State["problem"]>(null);
  const [offline, setOffline] = useState<Offline | null>(null);
  const [broken, setBroken] = useState<string | null>(null);

  const running = useRef(false), again = useRef(false);
  const sync = useCallback(async () => {
    // A change made while this runs gets sent right after.
    if (running.current) { again.current = true; return; }
    running.current = true;
    try {
      do {
        again.current = false;
        try {
          const t = await store.getToken(), who = (await store.lastCopy())?.who;
          if (who && (t || await signedIn())) await store.send(who, t);
          const c = await store.fetchCopy(t);
          if (!c) await store.dropCopy();
          const [o, p] = await Promise.all([store.allOps(), store.allPhotos()]);
          // Someone signed in again with changes still here from before.
          if (c && c.who !== who && (o.some((x) => x.who === c.who && !x.err) || p.some((x) => x.who === c.who && !x.err))) again.current = true;
          setCopy(c); setOps(o); setPhotos(p); setOnline(true); setProblem(null);
        } catch (e) {
          setOps(await store.allOps()); setPhotos(await store.allPhotos());
          setCopy((c) => (c === undefined ? null : c));
          if (e instanceof SignInNeeded) setProblem({ text: e.message, signIn: true });
          else if (isNetwork(e)) { setOnline(false); setProblem(null); }
          else setProblem({ text: (e as Error).message });
          break;
        }
      } while (again.current);
    } finally { running.current = false; }
  }, []);

  useEffect(() => {
    let on = true;
    (async () => {
      const [t, c, o, p] = await Promise.all([store.getToken(), store.lastCopy(), store.allOps(), store.allPhotos()]);
      if (!on) return;
      putToken(t); setOps(o); setPhotos(p);
      if (c) setCopy(c);
      await sync();
      const kept = await warm({ sw: "/crew-sw.js", scope: "/pit-crew" });
      if (on) setOffline(kept);
    })().catch((e) => { if (on) setBroken(e instanceof Error ? e.message : "This browser can't store anything."); });
    return () => { on = false; };
  }, [sync]);

  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const soon = () => { if (document.visibilityState !== "visible") return; if (t) clearTimeout(t); t = setTimeout(sync, 500); };
    const down = () => setOnline(false);
    const client = sb(), ch = client.channel("scouting").on("broadcast", { event: "crew" }, soon).on("broadcast", { event: "changed" }, soon).subscribe();
    const poll = setInterval(soon, 60_000);
    window.addEventListener("online", soon); window.addEventListener("offline", down); document.addEventListener("visibilitychange", soon);
    return () => { if (t) clearTimeout(t); clearInterval(poll); window.removeEventListener("online", soon); window.removeEventListener("offline", down); document.removeEventListener("visibilitychange", soon); client.removeChannel(ch); };
  }, [sync]);

  const who = copy?.who;
  const change = useCallback(async (c: Change) => {
    if (!who) return;
    await store.putOp(who, { ...c, id: crypto.randomUUID(), at: Date.now() });
    setOps(await store.allOps());
    void sync();
  }, [who, sync]);
  const addPhoto = useCallback(async (p: string, blob: Blob) => {
    if (!who) return;
    await store.putPhoto({ id: crypto.randomUUID(), who, problem: p, blob, at: Date.now() });
    setPhotos(await store.allPhotos());
    void sync();
  }, [who, sync]);

  const adopt = useCallback(async (t: string | null) => { await store.setToken(t); await store.dropCopy(); putToken(t); setProblem(null); }, []);
  const pair = useCallback(async (code: string) => { const w = await pairTablet(code); if (w.mode === "tablet") { await adopt(w.token); await sync(); } }, [adopt, sync]);
  const forget = useCallback(async () => { await adopt(null); setCopy(null); await sync(); }, [adopt, sync]);
  useEffect(() => { if (token) rpc("sct_pit_seen", { p_token: token }).catch(() => { /* only for "last on" in the portal */ }); }, [token]);

  // What the portal refused isn't shown as if it were saved.
  const mine = useMemo(() => ops.filter((o) => o.who === who), [ops, who]);
  const crew = useMemo(() => copy && applyOps(copy.crew, mine.filter((o) => !o.err).map((o) => o.op)), [copy, mine]);
  const pit = useMemo(() => copy?.pit ? applyUses(copy.pit, mine.filter((o) => !o.err).map((o) => o.op)) : null, [copy, mine]);
  const { live, now } = useLive(pit?.day ?? null);
  const [starts, ends] = [pit?.day?.active ? pit.day.starts : null, pit?.day?.ends ?? null];
  useEffect(() => {
    const go = () => pingOfficial({ code: "current", starts, ends });
    go();
    const t = setInterval(go, 150_000);
    return () => clearInterval(t);
  }, [starts, ends]);
  const rows = useMemo(() => (pit?.day ? dayRows(pit.day, live, now) : []), [pit, live, now]);

  const value = useMemo<State | null>(() => {
    if (!crew) return null;
    const pics = photos.filter((p) => p.who === who);
    return {
      crew, pit, live, now, rows, token, change, addPhoto, online, problem, offline, sync, photos: pics,
      next: rows.find((r) => r.state !== "done"), last: rows.filter((r) => r.state === "done").at(-1),
      waiting: mine.filter((o) => !o.err).length + pics.filter((p) => !p.err).length,
      failed: [...mine.flatMap((o) => (o.err ? [{ id: o.id, what: WHAT[o.op.k] + ("title" in o.op ? `: ${o.op.title}` : ""), err: o.err }] : [])), ...pics.flatMap((p) => (p.err ? [{ id: p.id, what: "Photo", err: p.err }] : []))],
      drop: async (id) => { await store.dropOps([id]); await store.dropPhoto(id); setOps(await store.allOps()); setPhotos(await store.allPhotos()); },
      forget,
    };
  }, [crew, pit, live, now, rows, token, change, addPhoto, online, problem, offline, sync, forget, photos, mine, who]);

  if (broken) return <div className="p-6"><p role="alert" className="text-lg">{broken}</p><p>Private browsing can&apos;t keep Pit Crew&apos;s data. Open this page in a normal window.</p></div>;
  if (copy === undefined) return <>{loading}</>;
  if (!crew) return <Welcome pair={pair} problem={online ? problem?.text ?? null : "Can't reach the portal. Check the connection."} />;
  return <C.Provider value={value}>{children}</C.Provider>;
}
