"use client";
import { useCallback, useEffect, useReducer, useState, type FormEvent, type PointerEvent } from "react";
import InstallHint, { keepPairing } from "@/components/InstallHint";
import { dueLabel, type Kind, type Priority } from "@/lib/tasks";
import { errMsg, rpc, useTaskPing } from "@/lib/tasks-client";

const KEY = "tsk-tv";
interface TvCard { n: number; title: string; status: string; priority: Priority; due: string | null; help: boolean; part: string | null; who: string[]; waiting: string | null }
interface TvBoard { id: string; name: string; color: string; done: number; total: number; late: number; recent: number; cards: TvCard[] }
interface TvState { ok: true; name?: string; seconds: number; today: string; statuses: { id: string; name: string; color: string; kind: Kind }[]; boards: TvBoard[] }
type Source = { token: string } | { slug: string };

export function TvClient() {
  const [src, setSrc] = useState<Source | null | undefined>(undefined);
  useEffect(() => {
    // The token and the address are only there in the browser.
    Promise.resolve().then(() => {
      const slug = new URLSearchParams(window.location.search).get("b");
      let token: string | null = null;
      try { token = localStorage.getItem(KEY); } catch { /* storage off: pair again after a reload */ }
      setSrc(slug ? { slug } : token ? { token } : null);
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
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const r = await rpc<{ ok: boolean; token?: string; error?: string }>("tsk_screen_pair", { p_code: code });
      if (r.ok && r.token) { keepPairing(); return onPaired(r.token); }
      setErr(r.error ?? "Couldn't pair.");
    } catch (x) { setErr(errMsg(x)); }
    setBusy(false);
  };
  return (
    <main className="flex min-h-[100dvh] items-center justify-center p-6">
      <form onSubmit={go} className="portal-surface w-full max-w-md rounded-2xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-8 text-center">
        <h1 className="font-display text-3xl font-extrabold !text-[color:var(--p-text)]">Pair this TV</h1>
        <p className="mt-2 text-sm text-[color:var(--p-text-muted)]">Get a 6-digit code in Tasks, under Admin → Shop TV.</p>
        <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoFocus aria-label="Pairing code" placeholder="000000"
          className="mt-5 w-full rounded-xl border-2 border-[color:var(--p-border-strong)] bg-transparent py-4 text-center font-mono text-4xl tracking-[0.3em]" />
        {err && <p role="alert" className="mt-3 text-sm text-[color:var(--p-error-text)]">{err}</p>}
        <button disabled={busy || code.length !== 6} className="mt-5 w-full rounded-xl bg-[color:var(--p-cta-bg)] py-4 text-lg font-bold text-[color:var(--p-cta-text)] disabled:opacity-50">{busy ? "Pairing…" : "Pair"}</button>
        <InstallHint />
      </form>
    </main>
  );
}

/** `pos` keeps counting up or down instead of wrapping, so going round the end never slides back past every board. */
interface At { pos: number; left: number; paused: boolean }
function step(s: At, a: { tick: number } | { by: number; seconds: number } | "pause"): At {
  if (a === "pause") return { ...s, paused: !s.paused };
  if ("tick" in a) return s.left > 1 ? { ...s, left: s.left - 1 } : { ...s, pos: s.pos + 1, left: a.tick };
  return { ...s, pos: s.pos + a.by, left: a.seconds };
}

function Tv({ src, onUnpair }: { src: Source; onUnpair: () => void }) {
  const [state, setState] = useState<TvState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [at, go] = useReducer(step, { pos: 0, left: 30, paused: false });
  const [drag, setDrag] = useState<{ x: number; dx: number } | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const load = useCallback(async () => {
    try {
      const r = await ("token" in src ? rpc<TvState | { ok: false }>("tsk_screen_state", { p_token: src.token }) : rpc<TvState | { ok: false }>("tsk_tv_board", { p_slug: src.slug }));
      if (r.ok) { setState(r); setErr(null); } else if ("token" in src) onUnpair(); else setErr("That board is gone, or you can't see it.");
    } catch { setErr("slug" in src ? "Can't load this board. Sign in to the portal first." : "Can't reach the server. Trying again…"); }
  }, [src, onUnpair]);
  useEffect(() => {
    Promise.resolve().then(() => { load(); setNow(Date.now()); });
    // Changes arrive by themselves; this keeps the dates right and catches anything missed.
    const again = setInterval(load, 60_000), clock = setInterval(() => setNow(Date.now()), 10_000);
    return () => { clearInterval(again); clearInterval(clock); };
  }, [load]);
  useTaskPing(load);
  const n = state?.boards.length ?? 0, seconds = state?.seconds ?? 30;
  const held = drag !== null;
  useEffect(() => { go({ by: 0, seconds }); }, [seconds]);
  useEffect(() => {
    if (n < 2 || at.paused || held) return;
    const t = setInterval(() => go({ tick: seconds }), 1000);
    return () => clearInterval(t);
  }, [n, seconds, at.paused, held]);
  useEffect(() => {
    if (n < 2) return;
    // The arrows on a keyboard or a TV remote.
    const key = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") go({ by: e.key === "ArrowLeft" ? -1 : 1, seconds });
      else if (e.key === " " && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); go("pause"); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [n, seconds]);

  if (!state) return <main className="grid min-h-[100dvh] place-items-center p-8 text-2xl text-[color:var(--p-text-muted)]">{err ?? "Loading…"}</main>;
  if (!n) return <main className="grid min-h-[100dvh] place-items-center p-8 text-center text-2xl text-[color:var(--p-text-muted)]">No boards to show. Pick some in Tasks, under Admin → Shop TV.</main>;
  const nth = (p: number) => ((p % n) + n) % n;
  const here = nth(at.pos);
  const drop = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (Math.abs(dx) > Math.min(160, e.currentTarget.clientWidth * 0.12)) go({ by: dx < 0 ? 1 : -1, seconds });
    setDrag(null);
  };
  const round = "grid size-[2.6em] shrink-0 place-items-center rounded-full border border-white/20 bg-white/5 text-[color:var(--p-text)] hover:bg-white/15";
  return (
    <main className="flex h-[100dvh] flex-col overflow-hidden text-[clamp(14px,1.15vw,30px)]">
      {err && <p role="alert" className="!m-0 px-[1.5vw] pt-[1vw] text-[#fca5a5]">{err}</p>}
      <div className={`relative min-h-0 flex-1 overflow-hidden ${n > 1 ? `touch-pan-y select-none ${held ? "cursor-grabbing" : "cursor-grab"}` : ""}`}
        onPointerDown={(e) => { if (n < 2 || e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); setDrag({ x: e.clientX, dx: 0 }); }}
        onPointerMove={(e) => { if (drag) setDrag({ x: drag.x, dx: e.clientX - drag.x }); }}
        onPointerUp={drop} onPointerCancel={() => setDrag(null)}>
        <div className={`absolute inset-0 ${held ? "" : "transition-transform duration-700 ease-in-out motion-reduce:transition-none"}`} style={{ transform: `translateX(calc(${-100 * at.pos}% + ${drag?.dx ?? 0}px))` }}>
          {(n > 1 ? [at.pos - 1, at.pos, at.pos + 1] : [at.pos]).map((p) => (
            <div key={p} aria-hidden={p !== at.pos} className="absolute inset-y-0 w-full" style={{ left: `${100 * p}%` }}><Page b={state.boards[nth(p)]} state={state} now={now} /></div>
          ))}
        </div>
      </div>
      {n > 1 && (
        <nav aria-label="Boards" className="flex items-center gap-[0.8em] px-[1.5vw] pb-[1vw]">
          <button type="button" aria-label="Previous board" onClick={() => go({ by: -1, seconds })} className={round}><Icon d="M15 5l-7 7 7 7" /></button>
          <button type="button" aria-label={at.paused ? "Play" : "Pause"} onClick={() => go("pause")} className={round}><Icon d={at.paused ? "M8 5l11 7-11 7z" : "M9 5v14M15 5v14"} /></button>
          <button type="button" aria-label="Next board" onClick={() => go({ by: 1, seconds })} className={round}><Icon d="M9 5l7 7-7 7" /></button>
          <div className="flex min-w-0 flex-1 flex-wrap justify-center">
            {state.boards.map((x, k) => (
              <button key={x.id} type="button" title={x.name} aria-label={x.name} aria-current={k === here || undefined} onClick={() => go({ by: k - here, seconds })} className="group grid h-[2em] place-items-center px-[0.3em]">
                <span className={`block h-[0.5em] rounded-full transition-all ${k === here ? "w-[2em] bg-white" : "w-[0.9em] bg-white/25 group-hover:bg-white/60"}`} />
              </button>
            ))}
          </div>
          <span role="timer" className="w-[16em] min-w-0 shrink text-right text-[color:var(--p-text-muted)]">
            <span className="block truncate tabular-nums">{at.paused ? "Paused" : `${state.boards[nth(at.pos + 1)].name} in ${at.left}s`}</span>
            <span aria-hidden className="mt-[0.3em] block h-[0.25em] overflow-hidden rounded-full bg-white/10"><span className="block h-full rounded-full bg-white/60" style={{ width: `${Math.min(100, (at.left / seconds) * 100)}%` }} /></span>
          </span>
        </nav>
      )}
    </main>
  );
}

const Icon = ({ d }: { d: string }) => <svg aria-hidden viewBox="0 0 24 24" className="size-[1.3em]" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;

/** One board, filling the screen. */
function Page({ b, state, now }: { b: TvBoard; state: TvState; now: number | null }) {
  const pct = b.total ? Math.floor((b.done / b.total) * 100) : 0;
  // A status nobody uses right now doesn't take up room.
  const cols = state.statuses.map((s) => ({ s, list: b.cards.filter((c) => c.status === s.id) })).filter((c) => c.list.length || c.s.kind === "ready" || c.s.kind === "active");
  return (
    <article aria-label={b.name} className="flex h-full flex-col overflow-hidden p-[1.5vw] pb-[1vw]">
      <header className="flex items-center gap-[2vw]">
        <h1 className="!m-0 max-w-[45vw] border-l-[0.5vw] pl-[1vw] font-display !text-[color:var(--p-text)] text-[2.8em] font-extrabold leading-tight" style={{ borderColor: b.color }}>{b.name}</h1>
        <div className="min-w-0 flex-1">
          <div role="progressbar" aria-label={`${b.name} progress`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-[0.9em] overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full brightness-125" style={{ width: `${pct}%`, background: pct === 100 ? "#15803d" : b.color }} /></div>
          <p className="!mb-0 !mt-[0.3em] text-[color:var(--p-text-muted)]"><b className="text-[color:var(--p-text)]">{pct}%</b> · {b.done} of {b.total} done{b.recent > 0 && ` · ${b.recent} finished this week`}{b.late > 0 && <b className="text-[#fca5a5]"> · {b.late} late</b>}</p>
        </div>
        {now && <time className="font-mono text-[2.2em] tabular-nums">{new Date(now).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" })}</time>}
      </header>
      <div className="mt-[1.2vw] grid min-h-0 flex-1 gap-[1vw]" style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(0, 1fr))` }}>
        {cols.map(({ s, list }) => (
          <section key={s.id} aria-label={s.name} className="flex min-h-0 flex-col rounded-[0.8em] bg-white/5 p-[0.8em]">
            <h2 className="!mx-0 !mb-[0.6em] !mt-0 flex items-center gap-[0.5em] font-body !text-[color:var(--p-text)] text-[1.15em] font-bold"><span aria-hidden className="size-[0.7em] rounded-full brightness-125" style={{ background: s.color }} />{s.name}<span className="ml-auto font-mono text-[0.9em] text-[color:var(--p-text-muted)]">{list.length}</span></h2>
            {/* Cards that don't fit wrap into a column off to the side, out of sight, so none is cut in half. */}
            <ul className="flex min-h-0 flex-1 flex-col flex-wrap gap-[0.6em] overflow-hidden">
              {list.map((c) => { const d = c.due ? dueLabel(c.due, state.today) : null; return (
                <li key={c.n} className={`w-full shrink-0 rounded-[0.6em] border bg-[color:var(--p-surface)] p-[0.7em] ${c.help ? "border-[#fcd34d]" : "border-white/10"}`}>
                  <p className="!m-0 line-clamp-3 font-semibold leading-snug">{c.title}</p>
                  {c.part && <p className="!m-0 truncate text-[0.8em] text-[color:var(--p-text-muted)]">↳ {c.part}</p>}
                  {c.help && <p className="!m-0 text-[0.85em] font-bold text-[#fcd34d]">✋ Needs help</p>}
                  {c.waiting && <p className="!m-0 line-clamp-2 text-[0.85em] font-semibold text-[#fca5a5]">Waiting on {c.waiting}</p>}
                  <p className="!mb-0 !mt-[0.25em] flex flex-wrap items-center gap-x-[0.7em] text-[0.85em] text-[color:var(--p-text-muted)]"><span>{c.who.join(", ") || "Nobody yet"}</span>
                    {(c.priority === "urgent" || c.priority === "high") && <b className="text-[#fca5a5]">{c.priority === "urgent" ? "Urgent" : "High"}</b>}
                    {d && <b className={`ml-auto ${d.tone === "late" ? "text-[#fca5a5]" : d.tone === "soon" ? "text-[#fcd34d]" : ""}`}>{d.text}</b>}</p>
                </li>
              ); })}
              {!list.length && <li className="text-[color:var(--p-text-muted)]">Nothing here.</li>}
            </ul>
          </section>
        ))}
      </div>
    </article>
  );
}
