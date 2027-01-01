"use client";
import { useCallback, useEffect, useReducer, useState, type FormEvent } from "react";
import InstallHint, { keepPairing } from "@/components/InstallHint";
import { STUCK, linksOf, linksText, dueText, isLate, isOpen, stamp, type TvItem, type TvList, type TvState } from "@/lib/checklists";
import { errMsg, rpc, useChkPing } from "@/lib/checklists-client";

const KEY = "chk-tv";
type Source = { token: string } | { list: string };

export function ChecklistTv() {
  const [src, setSrc] = useState<Source | null | undefined>(undefined);
  useEffect(() => {
    // The token and the address are only there in the browser.
    Promise.resolve().then(() => {
      const list = new URLSearchParams(window.location.search).get("list");
      let token: string | null = null;
      try { token = localStorage.getItem(KEY); } catch { /* storage off: pair again after a reload */ }
      setSrc(list ? { list } : token ? { token } : null);
    });
  }, []);
  const unpair = useCallback(() => { try { localStorage.removeItem(KEY); } catch { /* storage off */ } setSrc(null); }, []);
  const paired = (token: string) => { try { localStorage.setItem(KEY, token); } catch { /* storage off */ } setSrc({ token }); };
  return (
    <div data-portal-theme="dark" className="portal-root min-h-[100dvh] bg-[color:var(--p-bg)] text-[color:var(--p-text)]">
      {src === undefined ? null : src ? <Tv src={src} onUnpair={unpair} /> : <Pair onPaired={paired} />}
    </div>
  );
}

function Pair({ onPaired }: { onPaired: (token: string) => void }) {
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const r = await rpc<{ ok: boolean; token?: string; error?: string }>("chk_screen_pair", { p_code: code });
      if (r.ok && r.token) { keepPairing(); return onPaired(r.token); }
      setErr(r.error ?? "Couldn't pair.");
    } catch (x) { setErr(errMsg(x)); }
    setBusy(false);
  };
  return (
    <main className="flex min-h-[100dvh] items-center justify-center p-6">
      <form onSubmit={go} className="portal-surface w-full max-w-md rounded-2xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-8 text-center">
        <h1 className="font-display text-3xl font-extrabold !text-[color:var(--p-text)]">Pair this screen</h1>
        <p className="mt-2 text-sm text-[color:var(--p-text-muted)]">Get a 6-digit code in Checklists, under Admin → Buildspace screen.</p>
        <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoFocus aria-label="Pairing code" placeholder="000000" className="mt-5 w-full rounded-xl border-2 border-[color:var(--p-border-strong)] bg-transparent py-4 text-center font-mono text-4xl tracking-[0.3em]" />
        {err && <p role="alert" className="mt-3 text-sm text-[color:var(--p-error-text)]">{err}</p>}
        <button disabled={busy || code.length !== 6} className="mt-5 w-full rounded-xl bg-[color:var(--p-cta-bg)] py-4 text-lg font-bold text-[color:var(--p-cta-text)] disabled:opacity-50">{busy ? "Pairing…" : "Pair"}</button>
        <InstallHint />
      </form>
    </main>
  );
}

interface At { pos: number; left: number; paused: boolean }
const step = (s: At, a: { tick: number } | { by: number; seconds: number } | "pause"): At =>
  a === "pause" ? { ...s, paused: !s.paused } : "tick" in a ? (s.left > 1 ? { ...s, left: s.left - 1 } : { ...s, pos: s.pos + 1, left: a.tick }) : { ...s, pos: s.pos + a.by, left: a.seconds };

function Tv({ src, onUnpair }: { src: Source; onUnpair: () => void }) {
  const [state, setState] = useState<TvState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [asOf, setAsOf] = useState<number | null>(null);
  const [live, setLive] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const [at, go] = useReducer(step, { pos: 0, left: 30, paused: false });
  const load = useCallback(async () => {
    try {
      const r = await rpc<TvState | { ok: false }>("chk_tv", "token" in src ? { p_token: src.token } : { p_list: src.list });
      if (r.ok) { setState(r); setErr(null); setAsOf(Date.now()); } else if ("token" in src) onUnpair(); else setErr("Can't show this list. Sign in to the portal in this browser first, or check that the list still exists.");
    } catch { setErr("No connection."); }
  }, [src, onUnpair]);
  useEffect(() => {
    Promise.resolve().then(() => { load(); setNow(Date.now()); });
    // Ticks arrive by themselves; this catches anything missed.
    const again = setInterval(load, 60_000), clock = setInterval(() => setNow(Date.now()), 10_000);
    return () => { clearInterval(again); clearInterval(clock); };
  }, [load]);
  useChkPing(load, setLive);
  const n = state?.lists.length ?? 0, seconds = state?.seconds ?? 30;
  useEffect(() => {
    if (n < 2 || at.paused) return;
    const t = setInterval(() => go({ tick: seconds }), 1000);
    return () => clearInterval(t);
  }, [n, seconds, at.paused]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (n < 2) return;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") go({ by: e.key === "ArrowLeft" ? -1 : 1, seconds });
      else if (e.key === " " && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); go("pause"); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [n, seconds]);
  const center = "grid min-h-[100dvh] place-items-center p-8 text-center text-2xl text-[color:var(--p-text-muted)]";
  if (!state) return <main className={center}>{err ? `${err}${err === "No connection." ? " Trying again…" : ""}` : "Loading…"}</main>;
  if (!n) return <main className={center}>No checklists going right now. The next one shows up here when it&apos;s started.</main>;
  const here = ((at.pos % n) + n) % n, l = state.lists[here]!;
  const round = "grid size-[2.4em] shrink-0 place-items-center rounded-full border border-white/20 bg-white/5 hover:bg-white/15";
  return (
    <main className="flex h-[100dvh] flex-col overflow-hidden p-[1.5vw] text-[clamp(13px,1.15vw,30px)]">
      <Page key={l.id} l={l} now={now} />
      <footer className="mt-[0.8em] flex items-center gap-[0.7em] text-[color:var(--p-text-muted)]">
        {n > 1 && <nav aria-label="Lists" className="flex min-w-0 flex-wrap items-center gap-[0.5em]">
          <button type="button" aria-label="Previous list" onClick={() => go({ by: -1, seconds })} className={round}>‹</button>
          <button type="button" aria-label={at.paused ? "Play" : "Pause"} onClick={() => go("pause")} className={round}>{at.paused ? "▶\uFE0E" : "❚❚"}</button>
          <button type="button" aria-label="Next list" onClick={() => go({ by: 1, seconds })} className={round}>›</button>
          <span className="min-w-0 truncate tabular-nums">{here + 1} of {n}. {at.paused ? "Paused" : `${state.lists[(here + 1) % n]!.title} in ${at.left}s`}</span>
        </nav>}
        <span role="status" className={`ml-auto flex items-center gap-[0.5em] text-right ${err ? "font-bold text-[#fbbf24]" : ""}`}><span aria-hidden className={`size-[0.6em] shrink-0 rounded-full ${err ? "bg-[#fbbf24]" : live ? "bg-[#22c55e]" : "bg-white/40"}`} />{err ? `No connection${asOf ? `. This is from ${stamp(new Date(asOf).toISOString())}` : ""}` : live ? "Live" : "Updates every minute"}</span>
      </footer>
    </main>
  );
}

/** One list, filling the screen: what's left by section, then what's stuck and the latest ticks. */
function Page({ l, now }: { l: TvList; now: number | null }) {
  const r = l.rounds.find((x) => x.id === l.cur) ?? l.rounds[0]!;
  const m = (i: TvItem) => i.marks[r.id] ?? { state: "open" as const };
  const stuck = l.items.filter((i) => m(i).state === "stuck");
  const recent = l.items.filter((i) => m(i).state === "done" && m(i).at).sort((a, b) => m(b).at!.localeCompare(m(a).at!)).slice(0, 7);
  const pct = r.total ? Math.floor((100 * r.done) / r.total) : 0, all = r.total > 0 && r.done === r.total;
  const secs = l.sections.map((s) => { const x = l.items.filter((i) => i.section === s.id && m(i).state !== "skip"), left = x.filter((i) => isOpen(m(i).state)); return { s, left, total: x.length }; }).filter((x) => x.total);
  const going = secs.filter((x) => x.left.length), ready = secs.filter((x) => !x.left.length);
  return (
    <article aria-label={l.title} className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-start justify-between gap-[2vw]">
        <div className="min-w-0"><h1 className="!m-0 line-clamp-2 font-display text-[2.6em] font-extrabold leading-[1.1] !text-[color:var(--p-text)]">{l.title}</h1>
          <p className="!mb-0 !mt-[0.2em] text-[1.1em] text-[color:var(--p-text-muted)]">{linksText(linksOf(l))}</p></div>
        {now && <time className="shrink-0 font-mono text-[2.2em] tabular-nums">{new Date(now).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" })}</time>}
      </header>
      <div className="mt-[0.8em] flex flex-wrap items-baseline gap-x-[1.2em]"><b className="text-[2em] tabular-nums">{l.rounds.length > 1 ? `${r.name}: ` : ""}{r.done} of {r.total}</b>{r.stuck > 0 && <b className="text-[1.4em] text-[#fbbf24]">{r.stuck} stuck</b>}{r.due && <span className={`text-[1.3em] ${!all && isLate(r.due) ? "font-bold text-[#fca5a5]" : "text-[color:var(--p-text-muted)]"}`}>{!all && isLate(r.due) ? "Was due" : "By"} {dueText(r.due)}</span>}
        {l.rounds.length > 1 && <span className="ml-auto flex flex-wrap gap-[0.5em]">{l.rounds.map((x) => <span key={x.id} className={`rounded-full px-[0.9em] py-[0.25em] ${x.id === r.id ? "bg-white/90 font-bold text-[#0f0d0c]" : "bg-white/10 text-[color:var(--p-text-muted)]"}`}>{x.name} {x.done}/{x.total}</span>)}</span>}</div>
      <div role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="mt-[0.5em] flex h-[1em] shrink-0 overflow-hidden rounded-full bg-white/10"><span className="bg-[#22a04c] transition-[width] duration-700" style={{ width: `${r.total ? (100 * r.done) / r.total : 0}%` }} /><span className="bg-[#d97706] transition-[width] duration-700" style={{ width: `${r.total ? (100 * r.stuck) / r.total : 0}%` }} /></div>
      <div className="mt-[1em] grid min-h-0 flex-1 gap-[1em] max-md:overflow-y-auto md:grid-cols-[minmax(0,1fr)_24em]">
        <div className="flex min-h-0 flex-col">
          {all ? <p className="m-auto text-center font-display text-[3.4em] font-extrabold text-[#4ade80]">✓ {l.rounds.length > 1 ? `${r.name} is done` : "All done"}</p>
            : <div className="min-h-0 flex-1 overflow-hidden [column-gap:1em] [column-width:19em] max-md:overflow-visible">{going.map(({ s, left, total }) => (
              <section key={s.id} aria-label={s.name} className="mb-[1em] rounded-[0.7em] bg-white/5 p-[0.7em]">
                <h2 className="!m-0 flex items-baseline justify-between gap-[0.6em] font-body text-[1.15em] font-bold !text-[color:var(--p-text)]"><span className="min-w-0 break-words">{s.name}{s.who && <span className="text-[0.75em] font-normal text-[color:var(--p-text-muted)]"> {s.who}</span>}</span><span className="shrink-0 font-mono text-[0.8em] text-[color:var(--p-text-muted)]">{total - left.length}/{total}</span></h2>
                <ul className="!m-0 list-none !p-0">{left.map((i) => { const x = m(i); return (
                  <li key={i.id} className="flex break-inside-avoid items-start gap-[0.6em] py-[0.25em] leading-snug"><span aria-hidden className={`mt-[0.15em] grid size-[1.1em] shrink-0 place-items-center rounded-[0.25em] border-2 text-[0.95em] font-extrabold ${x.state === "stuck" ? "border-[#d97706] bg-[#d97706] text-white" : "border-white/40"}`}>{x.state === "stuck" ? "!" : ""}</span>
                    <span className="min-w-0 break-words"><b className="font-semibold">{i.title}</b><span className="text-[0.85em] text-[color:var(--p-text-muted)]">{[i.count > 1 && `${x.qty ?? 0} of ${i.count}`, i.bin && `Bin ${i.bin}`, i.who, i.optional && "optional"].filter(Boolean).map((t) => ` · ${t as string}`)}</span></span></li>); })}</ul>
              </section>))}</div>}
          {!all && ready.length > 0 && <p className="!mb-0 !mt-[0.5em] line-clamp-2 shrink-0 text-[#4ade80]">✓ {ready.map((x) => x.s.name).join(", ")}</p>}
        </div>
        <aside className="flex min-h-0 flex-col gap-[1em] overflow-hidden max-md:overflow-visible">
          {stuck.length > 0 && <section className="rounded-[0.7em] border-2 border-[#d97706] bg-[#d97706]/15 p-[0.8em]"><h2 className="!m-0 font-body text-[1.2em] font-bold !text-[#fbbf24]">Stuck</h2><ul className="!m-0 list-none !p-0">{stuck.slice(0, 6).map((i) => { const x = m(i); return <li key={i.id} className="py-[0.35em] leading-snug"><b>{i.title}</b><span className="block text-[0.9em]">{x.stuck ? STUCK[x.stuck].is : ""}{x.sby ? `, ${x.sby}` : ""}</span>{x.note && <span className="line-clamp-2 text-[0.85em] text-[color:var(--p-text-muted)]">{x.note}</span>}</li>; })}{stuck.length > 6 && <li>+{stuck.length - 6} more</li>}</ul></section>}
          <section className="min-h-0 overflow-hidden rounded-[0.7em] bg-white/5 p-[0.8em]"><h2 className="!m-0 font-body text-[1.2em] font-bold !text-[color:var(--p-text)]">Just checked off</h2><ul className="!m-0 list-none !p-0">{recent.map((i) => <li key={i.id} className="flex items-baseline gap-[0.5em] py-[0.3em] leading-snug"><span aria-hidden className="text-[#4ade80]">✓</span><span className="min-w-0 flex-1 break-words">{i.title}<span className="block text-[0.72em] text-[color:var(--p-text-muted)]">Checked off by {m(i).by ?? "someone"}</span></span><span className="shrink-0 text-[0.8em] tabular-nums text-[color:var(--p-text-muted)]">{stamp(m(i).at!)}</span></li>)}{!recent.length && <li className="py-[0.3em] text-[color:var(--p-text-muted)]">Nothing yet.</li>}</ul></section>
        </aside>
      </div>
    </article>
  );
}
