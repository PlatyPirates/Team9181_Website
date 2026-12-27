"use client";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import InstallHint, { keepPairing } from "@/components/InstallHint";
import { errMsg, rpc, usePing } from "@/lib/dashboard-client";
import { blockOk, dataKeys, dayStarter, keysOf, places, SIZES, starter, teamPages, type Item, type Ok, type TvLoaded } from "@/lib/dashboard";
import type { Day } from "@/lib/match-day";
import { pingOfficial } from "@/lib/official-ping";
import { DashProvider, type DashCtx } from "@/app/portal/dashboard/_components/ctx";
import Frame from "@/app/portal/dashboard/_components/Frame";
import Grid from "@/app/portal/dashboard/_components/Grid";
import { LiveDay, usesLive } from "@/app/portal/dashboard/_components/live";

const KEY = "dash-tv", LOOK = "dash-tv-light";
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* storage off: pair again after a reload */ } };
/** The database leaves out what a TV may not show, so the starting page can ask for everything. */
const ALL = new Set<Ok>(["tasks", "training", "training_done", "hours", "team_hours", "buys", "low", "batteries_ready", "team_page"]);
const SIZE = "m", HEAD = 58, PAD = 20, MIN_W = 1100, MAX_W = 1900, TURN = 20_000;

export function TeamTv() {
  // undefined: not read yet. null: use the account signed in here, or pair.
  const [token, setToken] = useState<string | null | undefined>(undefined), [light, setLight] = useState(false), [need, setNeed] = useState(false);
  useEffect(() => { Promise.resolve().then(() => { setToken(get(KEY)); setLight(get(LOOK) === "1"); }); }, []);
  const out = useCallback(() => { set(KEY, null); setToken(null); setNeed(true); }, []);
  return (
    <div data-portal-theme={light ? "light" : "dark"} className="portal-root min-h-[100dvh] overflow-hidden bg-[color:var(--p-bg)] text-[color:var(--p-text)]">
      {token === undefined ? null : need && !token ? <Pair onPaired={(t) => { set(KEY, t); setToken(t); setNeed(false); }} />
        : <Screen key={token ?? ""} token={token} onOut={out} light={light} onLight={() => { set(LOOK, light ? null : "1"); setLight(!light); }} />}
    </div>
  );
}

function Pair({ onPaired }: { onPaired: (token: string) => void }) {
  const [code, setCode] = useState(""), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const go = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const r = await rpc<{ ok: boolean; token?: string; error?: string }>("dash_screen_pair", { p_code: code });
      if (r.ok && r.token) { keepPairing(); return onPaired(r.token); }
      setErr(r.error ?? "Couldn't pair.");
    } catch (x) { setErr(errMsg(x)); }
    setBusy(false);
  };
  return (
    <main className="flex min-h-[100dvh] items-center justify-center p-6">
      <form onSubmit={go} className="portal-surface w-full max-w-md rounded-2xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-8 text-center">
        <h1 className="font-display text-3xl font-extrabold !text-[color:var(--p-text)]">Pair this TV</h1>
        <p className="mt-2 text-sm text-[color:var(--p-text-muted)]">Get a 6-digit code on the Team Dashboard: press TV, then Add a TV. Or <a className="text-[color:var(--p-accent)]!" href="/portal/login?next=/team-tv">sign in</a> on this screen.</p>
        <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoFocus aria-label="Pairing code" placeholder="000000"
          className="mt-5 w-full rounded-xl border-2 border-[color:var(--p-border-strong)] bg-transparent py-4 text-center font-mono text-4xl tracking-[0.3em]" />
        {err && <p role="alert" className="mt-3 text-sm text-[color:var(--p-error-text)]">{err}</p>}
        <button disabled={busy || code.length !== 6} className="mt-5 w-full rounded-xl bg-[color:var(--p-cta-bg)] py-4 text-lg font-bold text-[color:var(--p-cta-text)] disabled:opacity-50">{busy ? "Pairing…" : "Pair"}</button>
        <InstallHint />
      </form>
    </main>
  );
}

const sized = (f: () => void) => { window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); };
const useView = () => useSyncExternalStore(sized, () => `${window.innerWidth}x${window.innerHeight}`, () => "1920x1080").split("x").map(Number) as [number, number];

/** What's on the page now: the event day page during an event, without anything a TV has no data for or can't press. */
function shownOn(t: TvLoaded): Item[] {
  const p = teamPages(t.layout), day = !!t.event?.today && p.on;
  const all = day ? p.day ?? dayStarter(ALL) : p.main ?? starter(true, "lead", ALL);
  return all.flatMap((i): Item[] => {
    if (i.type === "btns" || i.type === "compare") return [];
    if (i.type !== "custom") return keysOf(i).every((k) => k in t.data) ? [i] : [];
    const blocks = (i.cfg.blocks ?? []).filter((b) => b.type !== "btns" && blockOk(b, ALL) && keysOf({ type: "custom", cfg: { blocks: [b] } }).every((k) => k in t.data));
    return blocks.length ? [{ ...i, cfg: { ...i.cfg, blocks } }] : [];
  });
}
const wanted = (t: TvLoaded): string[] | null => {
  const p = teamPages(t.layout), day = !!t.event?.today && p.on;
  return day ? (p.day ? null : dataKeys(dayStarter(ALL))) : p.main ? null : dataKeys(starter(true, "lead", ALL));
};

function Screen({ token, onOut, light, onLight }: { token: string | null; onOut: () => void; light: boolean; onLight: () => void }) {
  const [t, setT] = useState<(TvLoaded & { skew: number }) | null>(null), [err, setErr] = useState<string | null>(null), [awake, setAwake] = useState(true), [turn, setTurn] = useState(0);
  const load = useCallback(async () => {
    try {
      const at = Date.now();
      let r = await rpc<TvLoaded>("dash_tv", { p_token: token });
      if (!r.ok) return onOut();
      // A page nobody has published yet: only this side knows what the starting one shows.
      const keys = wanted(r);
      if (keys) r = await rpc<TvLoaded>("dash_tv", { p_token: token, p_keys: keys });
      if (!r.ok) return onOut();
      setT({ ...r, skew: Date.parse(r.now) - (at + (Date.now() - at) / 2) }); setErr(null);
    } catch (e) { setErr(/dash_tv/.test(errMsg(e)) ? "A Lead needs to run migration 0098 in Supabase first." : "Can't reach the server. Trying again…"); }
  }, [token, onOut]);
  const soon = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), last = useRef(0);
  const again = useCallback(() => { soon.current ??= setTimeout(() => { soon.current = undefined; last.current = Date.now(); load(); }, Math.max(400, last.current + 4000 - Date.now())); }, [load]);
  useEffect(() => { Promise.resolve().then(load); const i = setInterval(load, 60_000); return () => { clearInterval(i); clearTimeout(soon.current); soon.current = undefined; }; }, [load]);
  usePing("dashboard", true, again);
  usePing("scouting", true, again);
  const event = t?.event ?? null, code = event?.code, starts = event?.starts, ends = event?.ends;
  useEffect(() => { if (!code) return; const go = () => pingOfficial({ code, starts, ends }); go(); const i = setInterval(go, 150_000); return () => clearInterval(i); }, [code, starts, ends]);

  // Keeps the TV from going to sleep, and hides the buttons when nobody's touching it.
  useEffect(() => {
    let lock: WakeLockSentinel | null = null, on = true, hide: ReturnType<typeof setTimeout>;
    const ask = async () => { const l = document.visibilityState === "visible" ? await navigator.wakeLock?.request("screen").catch(() => null) : null; if (!l) return; if (on) lock = l; else l.release(); };
    const move = () => { setAwake(true); clearTimeout(hide); hide = setTimeout(() => setAwake(false), 4000); };
    ask(); move();
    document.addEventListener("visibilitychange", ask); window.addEventListener("pointermove", move); window.addEventListener("pointerdown", move); window.addEventListener("keydown", move);
    return () => { on = false; lock?.release(); clearTimeout(hide); document.removeEventListener("visibilitychange", ask); window.removeEventListener("pointermove", move); window.removeEventListener("pointerdown", move); window.removeEventListener("keydown", move); };
  }, []);

  const [vw, vh] = useView(), items = t ? shownOn(t) : [], at = places(items, false, SIZE);
  // The whole page on one screen when that stays readable. A longer one is shown a screenful at a time.
  const rows = at.reduce((n, p) => Math.max(n, p.y + p.h), 0), tall = rows * (SIZES[SIZE].row + SIZES[SIZE].gap) - SIZES[SIZE].gap + HEAD + PAD;
  const wide = Math.min(MAX_W, Math.max(MIN_W, (tall * vw) / vh)), scale = vw / wide, room = vh / scale - HEAD, more = Math.max(0, tall - HEAD - room), pages = more > 0 ? Math.ceil(more / (room * 0.85)) + 1 : 1;
  useEffect(() => { if (pages < 2) return; const i = setInterval(() => setTurn((n) => n + 1), TURN); return () => clearInterval(i); }, [pages]);
  const off = pages < 2 ? 0 : (more / (pages - 1)) * (turn % pages);

  const ctx: DashCtx = useMemo(() => ({
    team: true, runs: false, editing: false, tv: token ?? true, event, canPoll: false, scouted: 0, sound: false, skew: t?.skew ?? 0, data: t?.data ?? {}, ok: ALL,
    state: new Map((t?.state ?? []).map((s) => [`${s.w}|${s.k}`, s.v])), put: async () => false, patch: () => {}, press: () => {}, ask: () => {}, tickTask: async () => null, again: async () => { await load(); },
  }), [t, token, event, load]);

  if (!t) return <main className="grid min-h-[100dvh] place-items-center p-8 text-2xl text-[color:var(--p-text-muted)]">{err ?? "Loading…"}</main>;
  const btn = "rounded-lg border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] px-3 py-1.5 text-sm font-semibold text-[color:var(--p-text)]";
  const day = ((t.data.match ?? t.data.batteries) as { day?: Day | null } | undefined)?.day ?? null;
  return (
    <DashProvider value={ctx}>
      <main className={`relative h-[100dvh] overflow-hidden ${awake ? "" : "cursor-none"}`}>
        <div className="absolute left-0 top-0 origin-top-left" style={{ width: wide, transform: `scale(${scale})` }}>
          <header className="relative z-10 flex items-center gap-4 bg-[color:var(--p-bg)] px-5" style={{ height: HEAD }}>
            <h1 className="m-0! font-display text-2xl! font-extrabold text-[color:var(--p-text)]!">{event?.today ? event.name : "Team Dashboard"}</h1>
            {err && <span className="text-sm text-[color:var(--p-error-text)]">{err}</span>}
            {pages > 1 && <span className="flex gap-1.5" aria-label={`Screen ${(turn % pages) + 1} of ${pages}`}>{Array.from({ length: pages }, (_, i) => <span key={i} className={`size-2 rounded-full ${i === turn % pages ? "bg-[color:var(--p-accent)]" : "bg-[color:var(--p-border-strong)]"}`} />)}</span>}
            <Clock skew={t.skew} />
          </header>
          <div className="overflow-hidden px-5" style={{ height: room }}>
            <div className="pointer-events-none transition-transform duration-1000 motion-reduce:transition-none" style={{ transform: `translateY(${-off}px)` }}>
              <LiveDay day={day} on={items.some(usesLive)}>
                <Grid items={items} at={at} size={SIZE} phone={false} editing={false} flash={null} onPlace={() => {}} render={(i) => <Frame item={i} size={SIZE} table={false} onTable={() => {}} />} tools={() => null} />
              </LiveDay>
              {!items.length && <p className="p-10 text-center text-xl text-[color:var(--p-text-muted)]">Nothing on the team&apos;s page that a TV can show.</p>}
            </div>
          </div>
        </div>
        {awake && <div className="absolute bottom-4 right-4 z-20 flex gap-2">
          <button type="button" className={btn} onClick={onLight}>{light ? "Dark" : "Light"}</button>
          <button type="button" className={btn} onClick={() => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {}); }}>Full screen</button>
          {token ? <button type="button" className={btn} onClick={onOut}>Unpair</button> : <a className={`${btn} text-[color:var(--p-text)]! no-underline`} href="/portal/dashboard#team">Back</a>}
        </div>}
      </main>
    </DashProvider>
  );
}

function Clock({ skew }: { skew: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(i); }, []);
  return <span className="ml-auto text-xl font-bold tabular-nums">{new Date(now + skew).toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", hour: "numeric", minute: "2-digit" })}</span>;
}
