"use client";
import Link from "next/link";
import InstallHint, { keepPairing } from "@/components/InstallHint";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type TouchEvent } from "react";
import { pingOfficial } from "@/lib/official-ping";
import { errMsg, rpc, sb } from "@/lib/inventory-client";
import { ColorPill, EventClock, MatchDayView, Sides, Steps, useLive } from "@/components/scouting/MatchDay";
import { DEMO_PIT, DEMO_STEPS, STALE, batteryFacts, callFor, clock, colorOf, dayRows, demoDay, isRed, station, until, when, type Clock, type Pit, type Row } from "@/lib/match-day";
import type { Live } from "@/lib/nexus";
import { NexusLink } from "@/components/scouting/NexusLink";
import { BatteryList, DOT, MatchBattery, cta, ghost, matchLabel, type Saves } from "./Batteries";
import { StreamPage } from "./Stream";

const KEY = "sct-pit", LAST = "sct-pit-last", LIGHT = "sct-pit-light", STAY = "sct-pit-stay";
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* storage off */ } };
const muted = "text-[color:var(--p-text-muted)]";
const panel = "portal-surface rounded-[0.8em] border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-[0.9em]";
const lightChanged = (f: () => void) => { window.addEventListener(LIGHT, f); return () => window.removeEventListener(LIGHT, f); };

export function PitClient() {
  const [mode, setMode] = useState<{ demo: true } | { token: string | null } | null>(null);
  const light = useSyncExternalStore(lightChanged, () => read(LIGHT) === "1", () => false);
  useEffect(() => {
    // The address and the token are only there in the browser.
    Promise.resolve().then(() => setMode(new URLSearchParams(window.location.search).has("demo") ? { demo: true } : { token: read(KEY) }));
  }, []);
  const theme = () => { put(LIGHT, light ? null : "1"); window.dispatchEvent(new Event(LIGHT)); };
  return (
    <div data-portal-theme={light ? "parchment" : "dark"} className="portal-root min-h-[100dvh] bg-[color:var(--p-bg)] text-[color:var(--p-text)]">
      {!mode ? null : "demo" in mode ? <Demo onTheme={theme} /> : <Real key={mode.token} token={mode.token} setToken={(t) => { put(KEY, t); setMode({ token: t }); }} onTheme={theme} />}
    </div>
  );
}

function Welcome({ onPaired }: { onPaired: (token: string) => void }) {
  const [code, setCode] = useState(""), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const go = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { const r = await rpc<{ token?: string; error?: string }>("sct_device_pair", { p_code: code }); if (r.token) { keepPairing(); return onPaired(r.token); } setErr(r.error ?? "Couldn't pair."); } catch (x) { setErr(errMsg(x)); }
    setBusy(false);
  };
  return (
    <main className="flex min-h-[100dvh] items-center justify-center p-6">
      <form onSubmit={go} className="portal-surface w-full max-w-md rounded-2xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-8 text-center">
        <h1 className="font-display text-3xl font-extrabold !text-[color:var(--p-text)]">Pit screen</h1>
        <p className={`mt-2 ${muted}`}>For a TV or a shared tablet, type the 6-digit code from Competition → Pit screen.</p>
        <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" aria-label="Pairing code" placeholder="000000" className="mt-4 w-full rounded-xl border-2 border-[color:var(--p-border-strong)] bg-transparent py-4 text-center font-mono text-4xl tracking-[0.3em]" />
        {err && <p role="alert" className="mt-3 text-sm text-[color:var(--p-error-text)]">{err}</p>}
        <button disabled={busy || code.length !== 6} className={`${cta} mt-4 w-full`}>{busy ? "Pairing…" : "Pair this screen"}</button>
        <p className={`mb-0 mt-5 ${muted}`}>On your own device, <Link href="/portal/login?next=/pit" className="font-semibold underline">sign in</Link> instead, or <a href="/pit?demo=1" className="font-semibold underline">look at the demo</a>.</p>
        <InstallHint />
      </form>
    </main>
  );
}

function Real({ token, setToken, onTheme }: { token: string | null; setToken: (t: string | null) => void; onTheme: () => void }) {
  const [pit, setPit] = useState<Pit | null | undefined>(undefined);
  // When the copy on screen was loaded, if the newest try failed.
  const [offline, setOffline] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const r = await rpc<Pit | null>("sct_pit", { p_token: token });
      if (!r && token) return setToken(null);
      if (token) rpc("sct_pit_seen", { p_token: token }).catch(() => { /* only for "last on" in the portal */ });
      setPit(r); setOffline(null); put(LAST, r ? JSON.stringify({ at: Date.now(), pit: r }) : null);
    } catch (e) {
      let last: { at: number; pit: Pit } | null = null;
      try { last = JSON.parse(read(LAST) ?? "null"); } catch { /* not readable */ }
      setPit((p) => p ?? last?.pit);
      setOffline(last ? `Can't reach the website. This is from ${clock(last.at)}.` : `Can't load the pit screen. ${errMsg(e)}`);
    }
  }, [token, setToken]);
  useEffect(() => {
    Promise.resolve().then(load);
    const client = sb();
    let t: ReturnType<typeof setTimeout> | null = null;
    const soon = () => { if (t) clearTimeout(t); t = setTimeout(load, 500); };
    const ch = client.channel("scouting").on("broadcast", { event: "changed" }, soon).on("broadcast", { event: "crew" }, soon).subscribe();
    const again = setInterval(load, 60_000);
    window.addEventListener("online", soon);
    return () => { if (t) clearTimeout(t); clearInterval(again); window.removeEventListener("online", soon); client.removeChannel(ch); };
    // `load` only changes with the token, and a new token remounts this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { live, now } = useLive(pit?.day ?? null);
  const event = pit?.day?.id;
  const [starts, ends] = [pit?.day?.active ? pit.day.starts : null, pit?.day?.ends ?? null];
  useEffect(() => {
    // The server knows the event's code; this only says it's time to look.
    const go = () => pingOfficial({ code: "current", starts, ends });
    go();
    const again = setInterval(go, 150_000);
    return () => clearInterval(again);
  }, [starts, ends]);
  const saves = useMemo<Saves>(() => ({
    stream: async (url) => { await rpc("sct_pit_stream", { p_token: token, p_event: event, p_url: url }); await load(); },
    nexus: async (c) => { await rpc("sct_nexus_link", { p_token: token, p_event: event, p_key: c.event, p_team: c.team, p_code: c.key }); await load(); },
    clock: async (match, at) => { await rpc("sct_pit_clock", { p_token: token, p_event: event, p_match: match, p_at: at && new Date(at).toISOString() }); await load(); },
    use: async (match, u) => { await rpc("sct_pit_use", { p_token: token, p_event: event, p_match: match, p_battery: u?.battery ?? null, p_before: u?.before ?? null, p_after: u?.after ?? null, p_trouble: u?.trouble ?? [], p_note: u?.note ?? null }); await load(); },
    battery: async (b) => { await rpc("sct_pit_battery", { p_token: token, p_id: b.id, p_label: b.label, p_status: b.status, p_note: b.note, p_remove: !!b.remove }); await load(); },
  }), [token, event, load]);
  if (pit === undefined) return <main className={`grid min-h-[100dvh] place-items-center p-8 text-center text-2xl ${muted}`}>{offline ?? "Loading…"}</main>;
  if (pit === null) return <Welcome onPaired={setToken} />;
  // Phones and tablets that belong to someone without Pit Crew get the small pit screen. TVs and laptops stay here.
  if (!token && pit.can && !pit.can.crew && smallTouch()) { window.location.replace("/pit-crew"); return null; }
  return <Screen pit={pit} live={live} now={now} saves={saves} warn={offline} onTheme={onTheme} />;
}

const smallTouch = () => navigator.maxTouchPoints > 0 && window.matchMedia("(pointer: coarse) and (max-width: 1400px)").matches;

function Demo({ onTheme }: { onTheme: () => void }) {
  const { now } = useLive(null);
  const [step, setStep] = useState(0), [panelView, setPanelView] = useState(false);
  const [own, setOwn] = useState(DEMO_PIT);
  const [stream, setStream] = useState<string | null>(null);
  const [set, setSet] = useState<Clock | null>(null);
  const { day, live } = demoDay(step, now, set);
  const saves: Saves = {
    stream: async (url) => setStream(url),
    nexus: async () => { /* the demo has nothing to link */ },
    clock: async (k, at) => setSet(k && at ? { k, at, by: "Demo" } : null),
    use: async (match, u) => setOwn((o) => ({ ...o, uses: [...(u ? [{ event: "demo", eventName: day.name, match, by: "Demo", at: new Date().toISOString(), ...u }] : []), ...o.uses.filter((x) => x.match !== match)] })),
    battery: async ({ remove, ...b }) => setOwn((o) => ({ ...o, batteries: remove ? o.batteries.filter((x) => x.id !== b.id) : b.id ? o.batteries.map((x) => (x.id === b.id ? { ...b, id: x.id } : x)) : [...o.batteries, { ...b, id: `n${o.batteries.length}${b.label}` }] })),
  };
  if (!now) return null;
  const bar = (
    <div className="flex flex-wrap items-center gap-2 border-b-2 border-dashed border-[#c9a24b] px-3 py-2 text-sm">
      <b>Demo, made-up matches.</b>
      <label className="flex items-center gap-2">Show <select value={step} onChange={(e) => setStep(Number(e.target.value))} className="rounded-lg border border-[color:var(--p-border-strong)] bg-[color:var(--p-input-bg)] px-2 py-1.5">{DEMO_STEPS.map((s, i) => <option key={s} value={i}>{s}</option>)}</select></label>
      <button type="button" className="rounded-lg border border-[color:var(--p-border-strong)] px-3 py-1.5 font-semibold" onClick={() => setStep((step + 1) % DEMO_STEPS.length)}>Next step →</button>
      <button type="button" className="rounded-lg border border-[color:var(--p-border-strong)] px-3 py-1.5 font-semibold" onClick={() => setPanelView(!panelView)}>{panelView ? "Show the pit screen" : "Show the portal's panel"}</button>
    </div>
  );
  if (panelView) return <>{bar}<main className="mx-auto max-w-[900px] p-4 sm:p-6"><MatchDayView day={day} live={live} now={now} onClock={saves.clock} /></main></>;
  return <Screen pit={{ who: "Demo", day: { ...day, stream }, ...own }} live={live} now={now} saves={saves} warn={null} onTheme={onTheme} top={bar} />;
}

function Screen({ pit, live, now, saves, warn, onTheme, top }: { pit: Pit; live: Live | null; now: number; saves: Saves; warn: string | null; onTheme: () => void; top?: React.ReactNode }) {
  const { day } = pit;
  // Members who may not change Pit Crew entries only look at the batteries.
  const may = pit.can?.batteries ?? true;
  // A match someone tapped, instead of the next one.
  const [pinned, setPinned] = useState<string | null>(null);
  const [open, setOpen] = useState<{ match: string } | "list" | null>(null);
  useEffect(() => {
    // Keeps the screen on. The browser drops this when the tab is hidden, so ask again when it's back.
    let lock: { release: () => Promise<void> } | null = null, on = true;
    const ask = async () => { const l = document.visibilityState === "visible" ? await navigator.wakeLock?.request("screen").catch(() => null) : null; if (!l) return; if (on) lock = l; else l.release(); };
    ask();
    document.addEventListener("visibilitychange", ask);
    return () => { on = false; document.removeEventListener("visibilitychange", ask); lock?.release().catch(() => {}); };
  }, []);
  const rows = day ? dayRows(day, live, now) : [];
  const left = rows.filter((r) => r.state !== "done"), auto = left[0];
  const main = rows.find((r) => pinned && r.key === pinned) ?? auto;
  // Two pages: the pit and the live stream. Swipe, use the arrow keys, or tap the tabs.
  const [page, setPage] = useState<"pit" | "stream">("pit");
  const [follow, setFollow] = useState(() => read(STAY) !== "1");
  // When our match goes on the field it turns to the stream, and back once that match is over. Turning the page by hand
  // still works in between.
  const playing = follow && day?.stream && auto?.state === "field" && !auto.est ? auto.key ?? auto.name : null;
  const [was, setWas] = useState<string | null>(null);
  if (playing !== was) { setWas(playing); if (follow) setPage(playing ? "stream" : "pit"); }
  const touch = useRef<{ x: number; y: number } | null>(null);
  const down = (e: TouchEvent) => { touch.current = e.touches.length === 1 && !(e.target as Element).closest("dialog,input,select") ? { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY } : null; };
  const up = (e: TouchEvent) => {
    const a = touch.current, b = e.changedTouches[0]; touch.current = null;
    if (!a || !b) return;
    const x = b.clientX - a.x;
    if (Math.abs(x) > 60 && Math.abs(x) > 2 * Math.abs(b.clientY - a.y)) setPage(x < 0 ? "stream" : "pit");
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.altKey || e.ctrlKey || e.metaKey || (e.target as Element).closest?.("dialog,input,select")) return; if (e.key === "ArrowRight") setPage("stream"); else if (e.key === "ArrowLeft") setPage("pit"); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const usedIn = (r: Row | undefined) => pit.uses.find((u) => u.event === day?.id && u.match === r?.key);
  const label = (r: Row) => pit.batteries.find((b) => b.id === usedIn(r)?.battery)?.label;
  // The match we just played, until someone says how its battery did.
  const last = rows.filter((r) => r.state === "done").at(-1), lastUse = usedIn(last);
  const ask = last?.key && !(lastUse && (lastUse.after !== null || lastUse.trouble.length || lastUse.note)) ? last : null;
  const btn = "rounded-[0.5em] border border-[color:var(--p-border-strong)] px-[0.7em] py-[0.35em] text-[0.85em] font-semibold";
  const round = (r: Row, i: number) => {
    const t = r.queue ? until(r.queue, now) : until(r.start, now);
    return (
      <li key={`${r.name}${i}`}>
        <button type="button" aria-pressed={r === main} onClick={() => setPinned(r === auto ? null : r.key)} className="grid w-full grid-cols-[1fr_auto] items-center gap-x-[0.6em] border-t border-[color:var(--p-border)] py-[0.5em] text-left">
          <span className="flex items-center gap-[0.5em]"><b className="text-[1.15em]">{r.name}</b><ColorPill r={r} /></span>
          <span className="text-right font-bold tabular-nums">{r.queue ? when(r.queue, now, r.est) : r.start ? clock(r.start) : r.planned}</span>
          <span className={`text-[0.85em] ${muted}`}>against {(isRed(r) ? r.blue : r.red).join(", ")}</span>
          <span className={`text-right text-[0.85em] ${muted}`}>{t ? `${r.queue ? "queue " : ""}in ${t}` : ""}</span>
          <span className="col-span-2 text-[0.85em]">🔋 {label(r) ? <b>{label(r)}</b> : <span className={muted}>No battery picked</span>}</span>
        </button>
      </li>
    );
  };
  const call = main && callFor(main, now);
  const mainBattery = main && pit.batteries.find((b) => b.id === usedIn(main)?.battery), mainUse = usedIn(main);
  return (
    <div onTouchStart={down} onTouchEnd={up} className="flex min-h-[100dvh] touch-pan-y flex-col text-[clamp(15px,1.25vw,34px)] lg:h-[100dvh]">
      {top}
      <header className="flex flex-wrap items-center gap-x-[1.2em] gap-y-[0.3em] px-[1.2em] py-[0.6em]">
        <h1 className="m-0 min-w-0 truncate font-display text-[1.3em] font-extrabold !text-[color:var(--p-text)]">{day?.name ?? "Pit screen"}</h1>
        {!!pit.problems && <span className="rounded-full bg-[#c9a24b] px-[0.8em] py-[0.15em] font-bold text-[#1f1503]">🔧 {pit.problems} open {pit.problems === 1 ? "problem" : "problems"}</span>}
        {live && <span className={muted}>{[live.onField && `On the field: ${live.onField}`, live.queuing && `Queuing: ${live.queuing}`].filter(Boolean).join(" · ")}</span>}
        <span className="ml-auto flex flex-wrap items-center gap-[0.6em]">
          <span role="group" aria-label="Page" className="flex rounded-[0.5em] border border-[color:var(--p-border-strong)] p-[0.15em] text-[0.85em] font-semibold">
            {(["pit", "stream"] as const).map((x) => <button key={x} type="button" aria-pressed={page === x} onClick={() => setPage(x)} className={`rounded-[0.35em] px-[0.8em] py-[0.25em] ${page === x ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : ""}`}>{x === "pit" ? "Pit" : "Live stream"}</button>)}
          </span>
          {day?.stream && <button type="button" aria-pressed={follow} title="Turns to the live stream when Nexus says our match is on the field, and back afterwards" className={btn} onClick={() => { put(STAY, follow ? "1" : null); setFollow(!follow); }}>Auto-switch: {follow ? "on" : "off"}</button>}
          {pit.can?.crew && <a href="/pit-crew" className={`${btn} text-[color:var(--p-text)]! no-underline`}>Pit Crew</a>}
          <button type="button" className={btn} onClick={onTheme}>Light / dark</button>
          <button type="button" className={btn} onClick={() => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {}); }}>Full screen</button>
          <time className="text-[1.8em] font-extrabold tabular-nums leading-none">{clock(now)}</time>
        </span>
      </header>
      {warn && <p role="alert" className="mx-[1.2em] mb-[0.5em] rounded-[0.5em] bg-[#d99a1c] px-[0.8em] py-[0.3em] font-semibold text-black">⚠ {warn}</p>}
      {page === "stream" ? <StreamPage url={day?.stream ?? null} next={auto} now={now} canSet={!!day} save={saves.stream} onPit={() => setPage("pit")} />
      : <div className="grid min-h-0 flex-1 gap-[1em] px-[1.2em] pb-[0.8em] lg:grid-cols-[minmax(0,1fr)_minmax(19em,30%)]">
        <main className="flex min-h-0 min-w-0 flex-col gap-[1em] lg:overflow-y-auto">
          {main && call ? (
            <>
              <section aria-label="Our match" className={`grid gap-[0.8em] rounded-[1em] border-[0.55em] px-[0.9em] py-[0.6em] text-white sm:grid-cols-[1fr_auto] sm:items-center ${main.state === "queue" ? "border-[#ffcf33]" : "border-transparent"}`} style={{ background: colorOf(main) }}>
                <div>
                  <div className="text-[3.4em] font-extrabold leading-none">{main.name}</div>
                  <div className="mt-[0.4em] text-[1.5em] font-bold leading-tight">{isRed(main) ? "Red" : "Blue"} bumpers</div>
                  <div className="text-[1.1em]">Station {station(main)}</div>
                </div>
                <div role="status" className="sm:text-right">
                  <div className={`text-[1.1em] font-semibold ${main.state === "queue" ? "mb-[0.4em] inline-block rounded-full bg-[#ffcf33] px-[0.8em] py-[0.1em] text-[#1f1503]" : ""}`}>{call.title}</div>
                  <div className="text-[3em] font-extrabold leading-none">{call.big}</div>
                  {call.small && <div className="mt-[0.3em] text-[1.1em]">{call.small}</div>}
                </div>
              </section>
              {main !== auto && <button type="button" className={`${btn} self-start`} onClick={() => setPinned(null)}>← Back to {auto ? auto.name : "now"}</button>}
              <Steps r={main} />
              <div className="text-[1.15em]"><Sides r={main} names={day?.teams ?? {}} /></div>
              {main.key && (
                <section aria-label="Battery" className={`${panel} flex flex-wrap items-center gap-x-[1em] gap-y-[0.5em]`}>
                  <span className="text-[1.6em]" aria-hidden>🔋</span>
                  <div className="min-w-0 flex-1 basis-[10em]">
                    {mainBattery ? <><div className="flex items-center gap-[0.5em] text-[1.3em] font-bold leading-tight"><span aria-hidden className="size-[0.6em] rounded-full" style={{ background: DOT[mainBattery.status] }} />Battery {mainBattery.label}</div>
                      <div className={muted}>{[mainUse?.before != null && `${mainUse.before} V before`, mainUse?.after != null && `${mainUse.after} V after`, ...(mainUse?.trouble ?? []), mainUse?.note].filter(Boolean).join(" · ") || "No voltage written down yet"}</div></>
                      : <div className="text-[1.2em] font-bold">No battery picked for {main.name}</div>}
                  </div>
                  {may && <button type="button" className={mainBattery ? ghost : cta} onClick={() => setOpen({ match: main.key! })}>{mainBattery ? "Change or add notes" : "Pick a battery"}</button>}
                </section>
              )}
            </>
          ) : <section className={`${panel} grid flex-1 place-items-center py-[3em] text-center font-display text-[1.6em] font-bold`}>{!day ? "No current event. Pick one in Competition → Admin → Events." : rows.length ? `All ${rows.length} of our scheduled matches are played.` : "Our matches aren't in yet. They show up when the schedule is pasted in Competition → Admin → Events."}</section>}
        </main>
        <aside className="flex min-h-0 min-w-0 flex-col gap-[1em] lg:overflow-y-auto">
          {ask && may && (
            <section className="rounded-[0.8em] border-2 border-[#c9a24b] p-[0.9em]">
              <div className="font-bold">{lastUse ? `How did battery ${label(ask)} do in ${ask.name}?` : `Which battery ran in ${ask.name}?`}</div>
              <button type="button" className={`${ghost} mt-[0.5em]`} onClick={() => setOpen({ match: ask.key! })}>Write it down</button>
            </section>
          )}
          {live?.news.map((n) => <p key={`${n.at}${n.text}`} className={`${panel} m-0`}>📣 {n.text}{n.at ? <span className={muted}> · {clock(n.at)}</span> : null}</p>)}
          {day && !live?.ours.length && left.length > 0 && <div className={`${panel} text-[0.9em]`}><EventClock day={day} now={now} save={saves.clock} /></div>}
          {day && day.linked !== undefined && <div className={`${panel} text-[0.9em] empty:hidden`}><NexusLink day={day} link={saves.nexus} /></div>}
          <section aria-label="Next matches" className={panel}>
            <h2 className="mb-[0.3em] mt-0 font-display text-[1.2em] font-bold !text-[color:var(--p-text)]">Next matches</h2>
            {left.length > 1 ? <ul className="m-0 list-none p-0">{left.slice(1, 5).map(round)}</ul> : <p className={`m-0 ${muted}`}>{left.length ? "This is our last scheduled match." : "Nothing scheduled."}</p>}
          </section>
          <section aria-label="Batteries" className={panel}>
            <div className="mb-[0.5em] flex items-center justify-between gap-2"><h2 className="m-0 font-display text-[1.2em] font-bold !text-[color:var(--p-text)]">Batteries</h2>{may && <button type="button" className={btn} onClick={() => setOpen("list")}>{pit.batteries.length ? "Open list" : "+ Add"}</button>}</div>
            {!pit.batteries.length && <p className={`m-0 ${muted}`}>{may ? "Add your batteries to assign them to matches." : "No batteries yet."}</p>}
            <ul className="m-0 flex list-none flex-wrap gap-[0.4em] p-0">
              {pit.batteries.map((b) => { const x = batteryFacts(b, pit.uses, rows, day?.id, now); return <li key={b.id} className={`flex items-center gap-[0.4em] rounded-full border border-[color:var(--p-border-strong)] px-[0.7em] py-[0.15em] text-[0.9em] ${b.status === "out" ? "line-through opacity-60" : ""}`}><span aria-hidden className="size-[0.6em] rounded-full" style={{ background: DOT[b.status] }} /><b>{b.label}</b>{x.ahead[0]?.key ? <span className={muted}>{matchLabel(x.ahead[0].key).replace("Match ", "M")}</span> : null}{x.trouble ? <span title="Had problems">⚠</span> : null}</li>; })}
            </ul>
          </section>
          <p className={`m-0 text-[0.75em] ${muted}`}>{live ? <>{now - live.asOf > STALE ? "⚠ These times may be old. " : ""}Live from <a href="https://frc.nexus" target="_blank" rel="noreferrer" className="underline">Nexus</a>, updated {clock(live.asOf)}.</> : "Live times from Nexus take over when the event uses it."}</p>
        </aside>
      </div>}
      {open === "list" && <BatteryList pit={pit} rows={rows} now={now} saves={saves} onClose={() => setOpen(null)} />}
      {open && open !== "list" && <MatchBattery match={open.match} name={rows.find((r) => r.key === open.match)?.name ?? matchLabel(open.match)} played={rows.find((r) => r.key === open.match)?.state === "done"} pit={pit} rows={rows} now={now} saves={saves} onClose={() => setOpen(null)} onList={() => setOpen("list")} />}
    </div>
  );
}
