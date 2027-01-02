"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import InstallHint, { keepPairing } from "@/components/InstallHint";
import qrcode from "qrcode-generator";
import { createClient } from "@/utils/supabase/client";
import CelebrationHost from "@/components/Celebration";
import { celebrate, celebratePunch, isPunch, type PunchAnswer } from "@/lib/celebrate";
import Avatar from "@/components/profile/Avatar";
import { nowMs, kioskCode, prettyCode, timeLabel, type Celebrate } from "@/lib/attendance";
import type { AvatarConfig } from "@/lib/profile";
import { isPortalTheme, type PortalTheme } from "@/lib/portal-theme";
import PortalThemeToggle from "@/components/PortalThemeToggle";
import { DeckTile, useAttendancePing, useNow } from "@/app/portal/attendance/_components/live";

const KEY = "att-kiosk";
const THEME_KEY = "att-kiosk-theme";
const IDLE_MS = 15_000;

interface Stored { token: string; kioskId: string; name: string }
interface DeckItem { id: string; name: string; role: string; subteam: string | null; avatar: AvatarConfig | null; started_at: string; online: boolean }
interface State {
  now: number;
  kiosk: { id: string; name: string; paused: boolean; qr_seconds: number; code_secret: string; search: "off" | "on" | "pin" | "needs_mentor"; staff_pin: boolean };
  deck: DeckItem[];
  /** From 0131. moments: who just scanned this kiosk's code in or out (meetings only). */
  celebrate?: Celebrate;
  moments?: { id: number; what: "in" | "out"; at: string; name: string }[];
  away: { name: string; kind: string; at: string | null }[];
}
interface Meeting { title: string; starts_at: string; ends_at: string; location: string | null }
interface Person { id: string; name: string; role: string; subteam: string | null; avatar: AvatarConfig | null; in_since: string | null; has_pin: boolean }

const sb = () => createClient();

// ------------------------------------------------------------------ root

export function KioskClient() {
  const [stored, setStored] = useState<Stored | null | undefined>(undefined);
  const [theme, setTheme] = useState<PortalTheme>("dark");
  useEffect(() => {
    // Read the device token once on the client (localStorage isn't available on the server).
    try {
      const raw = localStorage.getItem(KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStored(raw ? (JSON.parse(raw) as Stored) : null);
      const t = localStorage.getItem(THEME_KEY);
      if (t && isPortalTheme(t)) setTheme(t);
    } catch { setStored(null); }
  }, []);
  const pickTheme = (t: PortalTheme) => { localStorage.setItem(THEME_KEY, t); setTheme(t); };
  const unpair = () => { localStorage.removeItem(KEY); setStored(null); };
  return (
    <div data-portal-theme={theme} className="portal-root min-h-[100dvh] bg-[color:var(--p-bg)] text-[color:var(--p-text)]">
      {stored === undefined ? null : stored ? (
        <Kiosk stored={stored} onUnpair={unpair} theme={theme} onTheme={pickTheme} />
      ) : (
        <Pair onPaired={(s) => { localStorage.setItem(KEY, JSON.stringify(s)); setStored(s); }} />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ pairing

function Pair({ onPaired }: { onPaired: (s: Stored) => void }) {
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const { data, error } = await sb().rpc("att_kiosk_pair", { p_code: code });
    setBusy(false);
    const r = data as { ok?: boolean; error?: string; token?: string; kiosk_id?: string; name?: string } | null;
    if (error || !r?.ok) { setErr(r?.error ?? error?.message ?? "Couldn't pair."); return; }
    keepPairing();
    onPaired({ token: r.token!, kioskId: r.kiosk_id!, name: r.name! });
  };
  return (
    <div className="flex min-h-[100dvh] items-center justify-center p-6">
      <form onSubmit={go} className="portal-surface w-full max-w-md rounded-2xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-8 text-center">
        <div className="font-mono text-xs uppercase tracking-[0.16em] text-[color:var(--p-accent)]">Attendance kiosk</div>
        <h1 className="mt-2 font-display text-3xl font-extrabold text-[color:var(--p-text)]">Pair this screen</h1>
        <p className="mt-2 text-sm text-[color:var(--p-text-muted)]">A mentor or Lead gets a 6-digit code in Attendance → Kiosks.</p>
        <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoFocus
          className="mt-5 w-full rounded-xl border-2 border-[color:var(--p-border-strong)] bg-transparent py-4 text-center font-mono text-4xl tracking-[0.4em]" placeholder="000000" />
        {err && <p className="mt-3 text-sm text-[color:var(--p-error-text)]">{err}</p>}
        <button disabled={busy || code.length !== 6} className="mt-5 w-full rounded-xl bg-[color:var(--p-cta-bg)] py-4 text-lg font-bold text-[color:var(--p-cta-text)] disabled:opacity-50">Pair</button>
        <InstallHint />
      </form>
    </div>
  );
}

// ------------------------------------------------------------------ main screen

function Kiosk({ stored, onUnpair, theme, onTheme }: { stored: Stored; onUnpair: () => void; theme: PortalTheme; onTheme: (t: PortalTheme) => void }) {
  const [state, setState] = useState<State | null>(null);
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [offset, setOffset] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [panel, setPanel] = useState<"none" | "search" | "staff" | "closeAll">("none");

  // The check-in screen covers the list of people, not the QR code, so the next person can keep scanning.
  const list = useRef<HTMLElement>(null);
  const lastMoment = useRef<number | null>(null);
  const busyPanel = useRef(false);
  useEffect(() => { busyPanel.current = panel !== "none"; }, [panel]);

  const load = useCallback(async () => {
    const t0 = Date.now();
    const { data, error } = await sb().rpc("att_kiosk_state", { p_token: stored.token });
    if (error) { setErr("Can't reach the server. Retrying…"); return; }
    const r = data as ({ ok: true } & State) | { ok: false; error: string };
    if (!r.ok) { if (r.error === "unpaired") onUnpair(); return; }
    setErr(null);
    setOffset(r.now * 1000 - (t0 + Date.now()) / 2);
    setState(r);
    const fresh = (r.moments ?? []).filter((m) => m.id > (lastMoment.current ?? 0));
    const first = lastMoment.current === null;
    lastMoment.current = Math.max(lastMoment.current ?? 0, ...fresh.map((m) => m.id));
    // Not for what happened before this page was open, and not over someone typing their name or PIN.
    if (!first && !busyPanel.current) celebrate(fresh.map((m) => ({ what: m.what, names: [m.name], at: m.at })), r.celebrate ?? "fun");
  }, [stored.token, onUnpair]);

  // Today's meeting for the header line. Optional: if the rpc isn't there yet, the header just shows the date.
  const loadMeeting = useCallback(async () => {
    const { data, error } = await sb().rpc("att_kiosk_meeting", { p_token: stored.token });
    if (!error) setMeeting((data as Meeting | null) ?? null);
  }, [stored.token]);

  useEffect(() => {
    // First load; after that Realtime pings (or the 60 s fallback) refresh it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    loadMeeting();
    const t = setInterval(() => { load(); loadMeeting(); }, 10 * 60_000); // keeps last-seen fresh even on a quiet day
    return () => clearInterval(t);
  }, [load, loadMeeting]);
  useAttendancePing(load);

  if (!state) return <div className="flex min-h-[100dvh] items-center justify-center text-[color:var(--p-text-muted)]">{err ?? "Loading…"}</div>;
  const k = state.kiosk;
  const here = state.deck.filter((d) => !d.online);
  const adults = state.deck.filter((d) => d.role !== "student");
  const students = state.deck.filter((d) => d.role === "student");
  const stats: [number, string][] = [
    [here.length, "On deck"],
    [here.filter((d) => d.role !== "student").length, "Mentors"],
    [state.deck.length - here.length, "Online"],
    [state.away.length, "Away"],
  ];

  return (
    <div className="flex min-h-[100dvh] flex-col">
      <header className="flex flex-wrap items-center justify-between gap-6 border-b border-[color:var(--p-border-strong)] px-6 py-4 lg:px-8">
        <div className="flex min-w-0 items-center gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#c9a24b] font-display text-lg font-extrabold text-[#3f0f1a] shadow">9181</span>
          <div className="min-w-0">
            <h1 className="font-display text-3xl font-extrabold leading-tight text-[color:var(--p-text)] lg:text-4xl">All hands, check in!</h1>
            <HeaderLine offset={offset} meeting={meeting} />
            {err && <p className="text-sm text-[color:var(--p-error-text)]">{err}</p>}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {stats.map(([n, label]) => (
            <div key={label} className="min-w-[5.5rem] border-l border-[color:var(--p-border-strong)] px-4 text-center first:border-l-0 lg:min-w-[7rem]">
              <div className="font-display text-4xl font-extrabold leading-none text-[color:var(--p-accent)] lg:text-5xl">{n}</div>
              <div className="mt-1.5 text-xs uppercase tracking-[0.18em] text-[color:var(--p-text-muted)]">{label}</div>
            </div>
          ))}
          <Clock offset={offset} />
          <button type="button" onClick={() => setPanel("staff")} aria-label="Kiosk menu" className="ml-1 rounded-lg px-2 py-1 text-xl text-[color:var(--p-text-faint)] hover:bg-[color:var(--p-hint-bg)]">⚙</button>
        </div>
      </header>

      <div className="grid flex-1 gap-8 p-6 lg:grid-cols-[minmax(300px,380px)_1fr] lg:px-8">
        <aside className="flex flex-col items-center gap-4">
          {k.paused ? (
            <div className="portal-surface flex aspect-square w-full items-center justify-center rounded-2xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-6 text-center text-xl text-[color:var(--p-text-muted)]">
              Check-in is paused on this screen.
            </div>
          ) : (
            <QrBlock secret={k.code_secret} seconds={k.qr_seconds} offset={offset} />
          )}
          {!k.paused && k.search !== "off" && (
            <button type="button" disabled={k.search === "needs_mentor"} onClick={() => setPanel("search")}
              className="w-full rounded-2xl border-2 border-[color:var(--p-border-strong)] py-5 text-2xl font-bold text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)] disabled:opacity-50">
              🔍 Find my name
            </button>
          )}
          {k.search === "needs_mentor" && <p className="text-center text-sm text-[color:var(--p-text-muted)]">Find my name opens once a mentor checks in.</p>}
        </aside>

        <main ref={list} className="min-w-0">
          {!state.deck.length && <p className="mt-10 text-center text-2xl text-[color:var(--p-text-muted)]">Nobody is checked in yet. Be the first!</p>}
          {[["Mentors & volunteers", adults], ["Students", students]].map(([label, list]) =>
            (list as DeckItem[]).length ? (
              <section key={label as string} className="mb-8">
                <h2 className="mb-3 text-sm font-bold uppercase tracking-[0.18em] text-[color:var(--p-accent)]">{label as string}</h2>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-5">
                  {(list as DeckItem[]).map((d) => (
                    <DeckTile key={d.id} size={84} large r={{ member_id: d.id, name: d.name, avatar_config: d.avatar, subteams: d.subteam ? [d.subteam] : [], started_at: d.started_at, online: d.online }} />
                  ))}
                </div>
              </section>
            ) : null,
          )}
        </main>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-[color:var(--p-border-strong)] px-6 py-4 text-base text-[color:var(--p-text-muted)] lg:px-8">
        <p className="min-w-0">
          {state.away.length > 0 && <>Away today: {state.away.map((a) => `${a.name}${awayNote(a)}`).join(" · ")}</>}
        </p>
        <button type="button" onClick={() => setPanel("closeAll")}
          className="rounded-xl border border-[color:var(--p-border-strong)] px-5 py-2.5 text-base text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)]">
          🔒 Check everyone out
        </button>
      </footer>

      <CelebrationHost beside={list} preload={state.celebrate !== "off"} />
      {panel === "search" && <SearchPanel look={state.celebrate ?? "fun"} token={stored.token} pinMode={k.search === "pin"} onClose={() => setPanel("none")} onDone={load} />}
      {(panel === "staff" || panel === "closeAll") && (
        <StaffPanel token={stored.token} name={k.name} hasPin={k.staff_pin} startClosing={panel === "closeAll"} onClose={() => setPanel("none")} onDone={load} onUnpair={onUnpair} theme={theme} onTheme={onTheme} />
      )}
    </div>
  );
}

function awayNote(a: State["away"][number]): string {
  const t = a.at ? timeLabel(a.at).replace(/\s?[AP]M$/i, "") : "";
  if (a.kind === "late") return t ? ` (late ${t})` : " (late)";
  if (a.kind === "early") return t ? ` (leaves ${t})` : " (leaves early)";
  return "";
}

function HeaderLine({ offset, meeting }: { offset: number; meeting: Meeting | null }) {
  const now = useNow();
  if (!now) return <p className="h-6" />;
  const day = new Date(now + offset).toLocaleDateString("en-US", { timeZone: "America/Chicago", weekday: "long", month: "short", day: "numeric" });
  const t = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" });
  const a = meeting ? t(meeting.starts_at) : "", b = meeting ? t(meeting.ends_at) : "";
  // "3:30–7:30 PM" when both ends share AM/PM, else "11:00 AM–1:00 PM".
  const span = meeting ? `${a.slice(-2) === b.slice(-2) ? a.slice(0, -3) : a}–${b}` : "";
  return (
    <p className="truncate text-lg text-[color:var(--p-text-muted)]">
      {[day, meeting ? `${meeting.title} ${span}` : null, meeting?.location].filter(Boolean).join(" · ")}
    </p>
  );
}

function Clock({ offset }: { offset: number }) {
  const now = useNow();
  if (!now) return null;
  return (
    <span className="ml-4 font-mono text-4xl tabular-nums text-[color:var(--p-text)] lg:text-5xl">
      {new Date(now + offset).toLocaleTimeString("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" })}
    </span>
  );
}

// ------------------------------------------------------------------ QR

function QrBlock({ secret, seconds, offset }: { secret: string; seconds: number; offset: number }) {
  const now = useNow();
  const t = (now || nowMs()) + offset;
  const w = Math.floor(t / 1000 / seconds);
  const left = seconds - Math.floor((t / 1000) % seconds);
  const [code, setCode] = useState<{ w: number; code: string } | null>(null);
  useEffect(() => {
    let live = true;
    kioskCode(secret, w).then((c) => { if (live) setCode({ w, code: c }); });
    return () => { live = false; };
  }, [secret, w]);
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const host = origin.replace(/^https?:\/\/(www\.)?/, "");
  const cells = useMemo(() => {
    if (!code) return null;
    const qr = qrcode(0, "M");
    qr.addData(`${origin}/here/${code.code}`);
    qr.make();
    const n = qr.getModuleCount();
    let d = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    return { n, d };
  }, [code, origin]);
  return (
    <div className="w-full text-center">
      <div className="rounded-2xl bg-white p-4 shadow-md">
        {cells ? (
          <svg viewBox={`-2 -2 ${cells.n + 4} ${cells.n + 4}`} className="block aspect-square w-full" role="img" aria-label="QR code to check in">
            <path d={cells.d} fill="#111" shapeRendering="crispEdges" />
          </svg>
        ) : <div className="aspect-square w-full" />}
      </div>
      <div className="mx-auto mt-2 h-1 overflow-hidden rounded-full bg-[color:var(--p-border)]">
        <div className="h-full bg-[color:var(--p-accent)] transition-[width] duration-1000 ease-linear" style={{ width: `${(left / seconds) * 100}%` }} />
      </div>
      <p className="mt-3 text-lg font-semibold text-[color:var(--p-text)]">Scan to check in or out</p>
      <p className="text-sm text-[color:var(--p-text-muted)]">
        or go to <b>{host}/here</b> and type
      </p>
      <p className="mt-1 font-mono text-4xl font-extrabold tracking-[0.18em] text-[color:var(--p-accent)]">{code ? prettyCode(code.code) : "···-···"}</p>
    </div>
  );
}

// ------------------------------------------------------------------ overlays

function Overlay({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  // Back to the main screen after 15 s without a touch.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  const bump = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => close.current(), IDLE_MS);
  }, []);
  useEffect(() => { bump(); return () => { if (timer.current) clearTimeout(timer.current); }; }, [bump]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4 sm:p-8" onPointerDown={bump} onKeyDown={bump}>
      <div className="portal-surface w-full max-w-3xl rounded-2xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-6 shadow-xl">
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className="rounded-lg px-3 py-1 text-lg text-[color:var(--p-text-muted)] hover:bg-[color:var(--p-hint-bg)]">✕ Close</button>
        </div>
        {children}
      </div>
    </div>
  );
}

const ROWS = ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"];

function Keyboard({ onKey }: { onKey: (k: string) => void }) {
  const key = "min-w-[2.6rem] flex-1 rounded-lg border border-[color:var(--p-border)] py-3 text-lg font-semibold hover:bg-[color:var(--p-hint-bg)] active:scale-95";
  return (
    <div className="mt-4 space-y-1.5">
      {ROWS.map((r) => (
        <div key={r} className="flex justify-center gap-1.5">
          {r.split("").map((c) => <button key={c} type="button" className={key} onClick={() => onKey(c)}>{c}</button>)}
        </div>
      ))}
      <div className="flex justify-center gap-1.5">
        <button type="button" className={`${key} max-w-[14rem]`} onClick={() => onKey(" ")}>space</button>
        <button type="button" className={`${key} max-w-[8rem]`} onClick={() => onKey("⌫")}>⌫</button>
        <button type="button" className={`${key} max-w-[8rem]`} onClick={() => onKey("clear")}>clear</button>
      </div>
    </div>
  );
}

function PinPad({ length, onDone, label }: { length: number | [number, number]; onDone: (pin: string) => void; label: string }) {
  const [pin, setPin] = useState("");
  const [min, max] = Array.isArray(length) ? length : [length, length];
  const press = (d: string) => {
    const next = d === "⌫" ? pin.slice(0, -1) : (pin + d).slice(0, max);
    setPin(next);
    if (min === max && next.length === max) { onDone(next); setPin(""); }
  };
  const key = "rounded-xl border border-[color:var(--p-border)] py-4 text-2xl font-bold hover:bg-[color:var(--p-hint-bg)] active:scale-95";
  return (
    <div className="mx-auto max-w-xs text-center">
      <p className="text-lg font-semibold">{label}</p>
      <div className="my-3 font-mono text-4xl tracking-[0.5em]">{"●".repeat(pin.length)}{"○".repeat(Math.max(0, min - pin.length))}</div>
      <div className="grid grid-cols-3 gap-2">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => <button key={d} type="button" className={key} onClick={() => press(d)}>{d}</button>)}
        <button type="button" className={key} onClick={() => press("⌫")}>⌫</button>
        <button type="button" className={key} onClick={() => press("0")}>0</button>
        {min !== max ? <button type="button" className={`${key} bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]`} disabled={pin.length < min} onClick={() => { onDone(pin); setPin(""); }}>OK</button> : <span />}
      </div>
    </div>
  );
}

function SearchPanel({ look, token, pinMode, onClose, onDone }: { look: Celebrate; token: string; pinMode: boolean; onClose: () => void; onDone: () => void }) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [pick, setPick] = useState<Person | null>(null);
  const [result, setResult] = useState<{ text: string; ok: boolean } | null>(null);
  useEffect(() => {
    // One read of the roster per open; filtering happens here in the browser.
    sb().rpc("att_kiosk_people", { p_token: token }).then(({ data, error }) => {
      const r = data as { ok?: boolean; people?: Person[]; mode?: string } | null;
      if (error || !r?.ok) setErr(r?.mode === "needs_mentor" ? "Find my name opens once a mentor checks in." : "Find my name is off. Scan the QR code.");
      else setPeople(r.people ?? []);
    });
  }, [token]);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    const all = people ?? [];
    if (!t) return all;
    return all.filter((p) => p.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(t)) || p.name.toLowerCase().startsWith(t));
  }, [people, q]);

  const punch = async (p: Person, pin: string | null) => {
    const action = p.in_since ? "out" : "in";
    const { data, error } = await sb().rpc("att_kiosk_punch", { p_token: token, p_member: p.id, p_action: action, p_pin: pin });
    const r = data as (PunchAnswer & { ok?: boolean; error?: string }) | null;
    if (error || !r?.ok) { setResult({ text: r?.error ?? error?.message ?? "That didn't work.", ok: false }); return; }
    const first = p.name.split(" ")[0];
    if (look !== "off" && isPunch(r)) { celebratePunch(action, r, { name: first, style: look }); onDone(); onClose(); return; }
    setResult({
      ok: true,
      text: action === "in"
        ? r.kind === "tracked" ? `Tracking your hours, ${first}. It's outside meeting time, so add a short note in Attendance when you stop.` : `Welcome aboard, ${first}!`
        : r.dropped ? "Checked out (under 2 minutes, not counted)."
        : r.kind === "tracked" ? `Stopped, ${first}. Add what you worked on in Attendance so your hours can be approved.` : `See you next time, ${first}!`,
    });
    onDone();
    setTimeout(onClose, r.kind === "tracked" ? 5000 : 2500);
  };
  const choose = (p: Person) => {
    setResult(null);
    if (pinMode && !p.has_pin) { setPick(p); setResult({ text: "Set a 4-digit kiosk PIN in Attendance → My hours first, or scan the QR code.", ok: false }); return; }
    if (pinMode) setPick(p); else { setPick(p); punch(p, null); }
  };

  return (
    <Overlay onClose={onClose}>
      {err ? <p className="py-10 text-center text-xl">{err}</p> : pick ? (
        <div className="py-4 text-center">
          <div className="flex justify-center"><Avatar seed={pick.id} config={pick.avatar} size={96} name={pick.name} /></div>
          <h2 className="mt-2 font-display text-3xl font-extrabold text-[color:var(--p-text)]">{pick.name}</h2>
          <p className="mb-4 text-[color:var(--p-text-muted)]">{pick.in_since ? "Checking out" : "Checking in"}</p>
          {result ? (
            <p className={`text-xl font-semibold ${result.ok ? "text-[#15803d] [[data-portal-theme=dark]_&]:text-[#7fc48c]" : "text-[color:var(--p-error-text)]"}`}>{result.text}</p>
          ) : null}
          {pinMode && pick.has_pin && !result?.ok && <div className="mt-4"><PinPad length={4} label="Your PIN" onDone={(pin) => punch(pick, pin)} /></div>}
          {!result?.ok && <button type="button" onClick={() => { setPick(null); setResult(null); }} className="mt-5 text-sm underline text-[color:var(--p-text-muted)]">Not me</button>}
        </div>
      ) : (
        <>
          <div className="rounded-xl border-2 border-[color:var(--p-border-strong)] px-4 py-3 text-2xl">{q || <span className="text-[color:var(--p-text-faint)]">Type your name…</span>}</div>
          <div className="mt-3 grid max-h-[38vh] grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
            {people === null ? <p className="col-span-full py-6 text-center text-[color:var(--p-text-muted)]">Loading…</p> :
              list.slice(0, 30).map((p) => (
                <button key={p.id} type="button" onClick={() => choose(p)}
                  className="flex items-center gap-2 rounded-xl border border-[color:var(--p-border)] p-2 text-left hover:bg-[color:var(--p-hint-bg)]">
                  <Avatar seed={p.id} config={p.avatar} size={40} name={p.name} />
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{p.name}</span>
                    <span className="block text-xs text-[color:var(--p-text-muted)]">{p.in_since ? "● on deck" : p.subteam ?? ""}</span>
                  </span>
                </button>
              ))}
          </div>
          <Keyboard onKey={(k) => setQ((s) => (k === "⌫" ? s.slice(0, -1) : k === "clear" ? "" : (s + k.toLowerCase()).slice(0, 30)))} />
        </>
      )}
    </Overlay>
  );
}

function StaffPanel({ token, name, hasPin, startClosing, onClose, onDone, onUnpair, theme, onTheme }: {
  token: string; name: string; hasPin: boolean; startClosing?: boolean; onClose: () => void; onDone: () => void; onUnpair: () => void; theme: PortalTheme; onTheme: (t: PortalTheme) => void;
}) {
  const [msg, setMsg] = useState<string | null>(null);
  const [closing, setClosing] = useState(!!startClosing && hasPin);
  const closeAll = async (pin: string) => {
    const { data, error } = await sb().rpc("att_kiosk_close_all", { p_token: token, p_pin: pin });
    const r = data as { ok?: boolean; error?: string; count?: number } | null;
    if (error || !r?.ok) { setMsg(r?.error ?? error?.message ?? "Didn't work."); return; }
    setMsg(`Checked out ${r.count} ${r.count === 1 ? "person" : "people"}.`);
    setClosing(false);
    onDone();
  };
  return (
    <Overlay onClose={onClose}>
      <h2 className="font-display text-2xl font-extrabold text-[color:var(--p-text)]">{name}</h2>
      {closing ? (
        <div className="mt-4"><PinPad length={[4, 8]} label="Staff PIN to check everyone out" onDone={closeAll} /></div>
      ) : (
        <div className="mt-4 grid items-center gap-3 sm:grid-cols-[1fr_1fr_auto]">
          <button type="button" disabled={!hasPin} onClick={() => { setMsg(null); setClosing(true); }}
            className="rounded-xl border border-[color:var(--p-border)] p-4 text-lg font-semibold hover:bg-[color:var(--p-hint-bg)] disabled:opacity-50">Check everyone out</button>
          <button type="button" onClick={() => { if (window.confirm("Unpair this screen? You'll need a new pairing code.")) onUnpair(); }}
            className="rounded-xl border border-[color:var(--p-border)] p-4 text-lg font-semibold hover:bg-[color:var(--p-hint-bg)]">Unpair this screen</button>
          <div className="flex justify-center px-6">
            <div className="origin-center scale-[1.35]"><PortalThemeToggle current={theme} onPick={onTheme} /></div>
          </div>
        </div>
      )}
      {!hasPin && !closing && <p className="mt-2 text-sm text-[color:var(--p-text-muted)]">Set a staff PIN for this kiosk in Attendance → Kiosks to check everyone out here.</p>}
      {msg && <p className="mt-3 text-lg">{msg}</p>}
    </Overlay>
  );
}
