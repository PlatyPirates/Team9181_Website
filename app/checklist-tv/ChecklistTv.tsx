"use client";
import { useCallback, useEffect, useReducer, useRef, useState, type FormEvent, type ReactNode } from "react";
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

/** `part` is the page of a list too long for one screen. `parts` in an action is how many the list on screen has now. */
interface At { pos: number; part: number; left: number; paused: boolean }
type Turn = { tick: number; parts: number } | { by: number; seconds: number; parts: number } | "pause";
const step = (s: At, a: Turn): At => {
  if (a === "pause") return { ...s, paused: !s.paused };
  const secs = "tick" in a ? a.tick : a.seconds, by = "tick" in a ? 1 : a.by;
  if ("tick" in a && s.left > 1) return { ...s, left: Math.min(s.left, secs) - 1 };
  const part = Math.min(s.part, a.parts - 1) + by;
  return part >= 0 && part < a.parts ? { ...s, part, left: secs } : { ...s, pos: s.pos + by, part: 0, left: secs };
};

function Tv({ src, onUnpair }: { src: Source; onUnpair: () => void }) {
  const [state, setState] = useState<TvState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [asOf, setAsOf] = useState<number | null>(null);
  const [live, setLive] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const [at, go] = useReducer(step, { pos: 0, part: 0, left: 30, paused: false });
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
  const [fit, setFit] = useState<{ id: string; parts: number }>({ id: "", parts: 1 });
  const n = state?.lists.length ?? 0, here = n ? ((at.pos % n) + n) % n : 0, l = state?.lists[here];
  const parts = l && fit.id === l.id ? fit.parts : 1, turns = n > 1 || parts > 1;
  // Pages of one list turn faster, so nobody waits long for the rest of it.
  const seconds = parts > 1 ? Math.min(state?.seconds ?? 30, 15) : state?.seconds ?? 30;
  useEffect(() => {
    if (!turns || at.paused) return;
    const t = setInterval(() => go({ tick: seconds, parts }), 1000);
    return () => clearInterval(t);
  }, [turns, seconds, parts, at.paused]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!turns) return;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") go({ by: e.key === "ArrowLeft" ? -1 : 1, seconds, parts });
      else if (e.key === " " && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); go("pause"); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [turns, seconds, parts]);
  const center = "grid min-h-[100dvh] place-items-center p-8 text-center text-2xl text-[color:var(--p-text-muted)]";
  if (!state) return <main className={center}>{err ? `${err}${err === "No connection." ? " Trying again…" : ""}` : "Loading…"}</main>;
  if (!l) return <main className={center}>No checklists going right now. The next one shows up here when it&apos;s started.</main>;
  const part = Math.min(at.part, parts - 1), next = part + 1 < parts ? `Page ${part + 2}` : n > 1 ? state.lists[(here + 1) % n]!.title : "Page 1";
  const round = "grid size-[2em] shrink-0 place-items-center rounded-full border border-white/20 bg-white/5 hover:bg-white/15";
  return (
    <main className="flex h-[100dvh] flex-col overflow-hidden p-[1.5vw] text-[clamp(13px,min(1.15vw,2.05vh),30px)]">
      <Page key={l.id} l={l} now={now} part={part} onParts={setFit} />
      <footer className="mt-[0.6em] flex min-h-[2em] shrink-0 items-center gap-[0.7em] text-[color:var(--p-text-muted)]">
        {turns && <nav aria-label="Lists and pages" className="flex min-w-0 flex-wrap items-center gap-[0.5em]">
          <button type="button" aria-label="Previous" onClick={() => go({ by: -1, seconds, parts })} className={round}>‹</button>
          <button type="button" aria-label={at.paused ? "Play" : "Pause"} onClick={() => go("pause")} className={round}>{at.paused ? "▶\uFE0E" : "❚❚"}</button>
          <button type="button" aria-label="Next" onClick={() => go({ by: 1, seconds, parts })} className={round}>›</button>
          <span className="min-w-0 truncate tabular-nums">{n > 1 && `List ${here + 1} of ${n}. `}{parts > 1 && <b className="text-[color:var(--p-text)]">Page {part + 1} of {parts}. </b>}{at.paused ? "Paused" : `${next} in ${Math.min(at.left, seconds)}s`}</span>
        </nav>}
        <span role="status" className={`ml-auto flex items-center gap-[0.5em] text-right ${err ? "font-bold text-[#fbbf24]" : ""}`}><span aria-hidden className={`size-[0.6em] shrink-0 rounded-full ${err ? "bg-[#fbbf24]" : live ? "bg-[#22c55e]" : "bg-white/40"}`} />{err ? `No connection${asOf ? `. This is from ${stamp(new Date(asOf).toISOString())}` : ""}` : live ? "Live" : "Updates every minute"}</span>
      </footer>
    </main>
  );
}

/** One list, filling the screen: what's left by section, then what's stuck and the latest ticks. */
function Page({ l, now, part, onParts }: { l: TvList; now: number | null; part: number; onParts: (f: { id: string; parts: number }) => void }) {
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
      <div className={`mt-[1em] grid min-h-0 flex-1 grid-cols-1 gap-[1em] max-md:overflow-y-auto ${stuck.length || recent.length ? "md:grid-cols-[minmax(0,1fr)_21em]" : ""}`}>
        <div className="flex min-h-0 flex-col">
          {all ? <p className="m-auto text-center font-display text-[3.4em] font-extrabold text-[#4ade80]">✓ {l.rounds.length > 1 ? `${r.name} is done` : "All done"}</p>
            : <Fitted id={l.id} secs={going.map(({ s, left, total }) => ({ id: s.id, name: s.name, who: s.who, count: `${total - left.length}/${total}`, items: left.map((i) => ({ i, x: m(i) })) }))} part={part} onParts={onParts} />}
          {!all && ready.length > 0 && <p className="!mb-0 !mt-[0.5em] line-clamp-2 shrink-0 text-[#4ade80]">✓ {ready.map((x) => x.s.name).join(", ")}</p>}
        </div>
        {(stuck.length > 0 || recent.length > 0) && <aside className="flex min-h-0 flex-col gap-[1em] overflow-hidden max-md:overflow-visible">
          {stuck.length > 0 && <section className="rounded-[0.7em] border-2 border-[#d97706] bg-[#d97706]/15 p-[0.8em]"><h2 className="!m-0 font-body text-[1.2em] font-bold !text-[#fbbf24]">Stuck</h2><ul className="!m-0 list-none !p-0">{stuck.slice(0, 6).map((i) => { const x = m(i); return <li key={i.id} className="py-[0.35em] leading-snug"><b>{i.title}</b><span className="block text-[0.9em]">{x.stuck ? STUCK[x.stuck].is : ""}{x.sby ? `, ${x.sby}` : ""}</span>{x.note && <span className="line-clamp-2 text-[0.85em] text-[color:var(--p-text-muted)]">{x.note}</span>}</li>; })}{stuck.length > 6 && <li>+{stuck.length - 6} more</li>}</ul></section>}
          {recent.length > 0 && <section className="min-h-0 overflow-hidden rounded-[0.7em] bg-white/5 p-[0.8em]"><h2 className="!m-0 font-body text-[1.2em] font-bold !text-[color:var(--p-text)]">Just checked off</h2><ul className="!m-0 list-none !p-0">{recent.map((i) => <li key={i.id} className="flex items-baseline gap-[0.5em] py-[0.3em] leading-snug"><span aria-hidden className="text-[#4ade80]">✓</span><span className="min-w-0 flex-1 break-words">{i.title}<span className="block text-[0.72em] text-[color:var(--p-text-muted)]">Checked off by {m(i).by ?? "someone"}</span></span><span className="shrink-0 text-[0.8em] tabular-nums text-[color:var(--p-text-muted)]">{stamp(m(i).at!)}</span></li>)}</ul></section>}
        </aside>}
      </div>
    </article>
  );
}

interface Sec { id: string; name: string; who?: string | null; count: string; items: { i: TvItem; x: { state: string; qty?: number | null } }[] }
/** Items `from` to `to` of section `at`. */
interface Piece { at: number; from: number; to: number }
interface Layout { scale: number; per: number; cols: Piece[][] }
// Text sizes to try, biggest first. Smaller than the last one is hard to read across a room, so then it turns pages.
const SCALES = [1, 0.93, 0.86, 0.79, 0.72];
const COL = 19;

/** Fills columns `high` pixels tall, in order. A section that goes on in the next column gets its name again there. */
function pack(sizes: { head: number; again: number; rows: number[] }[], high: number, pad: number, gap: number): Piece[][] {
  const cols: Piece[][] = [[]];
  let y = 0;
  const turn = () => { cols.push([]); y = 0; };
  sizes.forEach((z, at) => {
    for (let from = 0; from < z.rows.length;) {
      const left = z.rows.length - from;
      let used = y + pad + (from ? z.again : z.head), n = 0;
      while (n < left && used + z.rows[from + n]! <= high) used += z.rows[from + n++]!;
      // Never one lone item under a name at the bottom, or carried over by itself.
      if (n < Math.min(2, left) && y > 0) { turn(); continue; }
      if (left - n === 1 && n > 2) n--;
      n = Math.max(1, n);
      cols.at(-1)!.push({ at, from, to: from + n });
      from += n;
      if (from < z.rows.length) turn(); else y = used + gap;
    }
  });
  return cols;
}

const Head = ({ s, again }: { s: Sec; again?: boolean }) => <h2 className="!m-0 flex items-baseline justify-between gap-[0.6em] font-body text-[1.15em] font-bold !text-[color:var(--p-text)]"><span className="min-w-0 break-words">{s.name}{again ? <span className="text-[0.75em] font-normal text-[color:var(--p-text-muted)]"> continued</span> : s.who && <span className="text-[0.75em] font-normal text-[color:var(--p-text-muted)]"> {s.who}</span>}</span><span className="shrink-0 font-mono text-[0.8em] text-[color:var(--p-text-muted)]">{s.count}</span></h2>;
const Rows = ({ items }: { items: Sec["items"] }): ReactNode => items.map(({ i, x }) => (
  <li key={i.id} className="flex items-start gap-[0.6em] py-[0.25em] leading-snug"><span aria-hidden className={`mt-[0.15em] grid size-[1.1em] shrink-0 place-items-center rounded-[0.25em] border-2 text-[0.95em] font-extrabold ${x.state === "stuck" ? "border-[#d97706] bg-[#d97706] text-white" : "border-white/40"}`}>{x.state === "stuck" ? "!" : ""}</span>
    <span className="min-w-0 break-words"><b className="font-semibold">{i.title}</b><span className="text-[0.85em] text-[color:var(--p-text-muted)]">{[i.count > 1 && `${x.qty ?? 0} of ${i.count}`, i.bin && `Bin ${i.bin}`, i.who, i.optional && "optional"].filter(Boolean).map((t) => ` · ${t as string}`)}</span></span></li>));

/** Every item that's left, always. The text shrinks until it all fits; a list too long even for that is split into pages. */
function Fitted({ id, secs, part, onParts }: { id: string; secs: Sec[]; part: number; onParts: (f: { id: string; parts: number }) => void }) {
  const box = useRef<HTMLDivElement>(null), ruler = useRef<HTMLDivElement>(null);
  const [lay, setLay] = useState<Layout | null>(null);
  const text = JSON.stringify(secs);
  useEffect(() => {
    const b = box.current, u = ruler.current;
    if (!b || !u) return;
    const fit = () => {
      const base = parseFloat(getComputedStyle(b).fontSize), wide = b.clientWidth, high = b.clientHeight;
      const tall = (e: Element) => e.getBoundingClientRect().height;
      let got: Layout | null = null;
      // A phone scrolls instead.
      if (window.innerWidth >= 768) for (const scale of SCALES) {
        const em = base * scale, per = Math.max(1, Math.floor((wide + em) / ((COL + 1) * em)));
        u.style.fontSize = `${em}px`; u.style.width = `${(wide - em * (per - 1)) / per - 1.4 * em}px`;
        const sizes = [...u.children].map((c) => ({ head: tall(c.children[0]!), again: tall(c.children[1]!), rows: [...c.children[2]!.children].map(tall) }));
        got = { scale, per, cols: pack(sizes, high, 1.4 * em, em) };
        if (got.cols.length <= per) break;
      }
      setLay(got);
      onParts({ id, parts: got ? Math.ceil(got.cols.length / got.per) : 1 });
    };
    // Runs right away, and when the screen or the space beside it changes.
    const o = new ResizeObserver(fit);
    o.observe(b);
    let on = true;
    document.fonts.ready.then(() => { if (on) fit(); });
    return () => { on = false; o.disconnect(); };
  }, [id, text, onParts]);
  const card = "rounded-[0.7em] bg-white/5 p-[0.7em]";
  const cols = lay ? lay.cols.slice(part * lay.per, (part + 1) * lay.per) : [secs.map((s, at) => ({ at, from: 0, to: s.items.length }))];
  return (
    <div ref={box} className="relative min-h-0 flex-1 md:overflow-hidden">
      <div aria-hidden ref={ruler} className="pointer-events-none invisible absolute left-0 top-0 h-0 overflow-hidden">{secs.map((s) => <div key={s.id}><Head s={s} /><Head s={s} again /><ul className="!m-0 list-none !p-0"><Rows items={s.items} /></ul></div>)}</div>
      <div className="grid items-start gap-[1em]" style={lay ? { fontSize: `${lay.scale}em`, gridTemplateColumns: `repeat(${lay.per}, minmax(0, 1fr))` } : undefined}>{cols.map((c, n) => (
        <div key={n} className="grid min-w-0 gap-[1em]">{c.map(({ at, from, to }) => { const s = secs[at]; return s && (
          <section key={s.id} aria-label={s.name} className={card}><Head s={s} again={from > 0} /><ul className="!m-0 list-none !p-0"><Rows items={s.items.slice(from, to)} /></ul></section>); })}</div>))}</div>
    </div>
  );
}
