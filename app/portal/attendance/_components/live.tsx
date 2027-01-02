"use client";
// Live pieces of Attendance. Everything here talks to Supabase straight from the
// browser (no Next.js route in between), so ticking timers, live updates and
// check-ins cost no Vercel CPU:
//   - timers tick from each session's start time with one shared 1-second clock;
//   - the on-deck list re-reads att_on_deck() when the "attendance" Realtime
//     broadcast pings (it carries no data), or every 60 s if Realtime is down,
//     and never while the tab is hidden;
//   - Check in / Check out call the att_check() database function directly.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import TasksToday from "@/components/TasksToday";
import Avatar from "@/components/profile/Avatar";
import { clock, duration, stopwatch, subteamColor, type Celebrate, type DeckRow, type HoursFormat, type MeetingWindow } from "@/lib/attendance";
import { celebratePunch } from "@/lib/celebrate";
import { NeedsNoteList, NoteForm, type NeedsNote, type PhotoMode } from "./track";
import { UndoCheck, undoneText } from "./undo";
import { useOnReturn } from "@/lib/use-on-return";
import { box } from "@/components/portal/look-classes";

// ------------------------------------------------------------------ shared clock

let nowValue = 0;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
function subscribeNow(cb: () => void) {
  listeners.add(cb);
  if (!timer) {
    nowValue = Date.now();
    timer = setInterval(() => { nowValue = Date.now(); listeners.forEach((l) => l()); }, 1000);
  }
  return () => {
    listeners.delete(cb);
    if (!listeners.size && timer) { clearInterval(timer); timer = null; }
  };
}
/** Current time, ticking every second in the browser (0 during server render). */
export function useNow(): number {
  return useSyncExternalStore(subscribeNow, () => nowValue, () => 0);
}

export function Ticker({ since, className }: { since: string; className?: string }) {
  const now = useNow();
  return <span className={`font-mono tabular-nums ${className ?? ""}`}>{now ? stopwatch(now - Date.parse(since)) : "–:––:––"}</span>;
}

// ------------------------------------------------------------------ live data

/** Calls `onPing` whenever any check-in changes (Realtime broadcast), with a 60 s fallback poll. */
export function useAttendancePing(onPing: () => void, enabled = true) {
  const cb = useRef(onPing);
  useEffect(() => { cb.current = onPing; }, [onPing]);
  useEffect(() => {
    if (!enabled) return;
    const sb = createClient();
    let live = false;
    let debounce: ReturnType<typeof setTimeout> | null = null;
    const fire = () => {
      if (document.visibilityState !== "visible") return;
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => cb.current(), 400);
    };
    const ch = sb.channel("attendance").on("broadcast", { event: "changed" }, fire).subscribe((status) => { live = status === "SUBSCRIBED"; });
    const poll = setInterval(() => { if (!live) fire(); }, 60_000);
    const onVis = () => { if (document.visibilityState === "visible") fire(); };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(poll);
      if (debounce) clearTimeout(debounce);
      document.removeEventListener("visibilitychange", onVis);
      sb.removeChannel(ch);
    };
  }, [enabled]);
}

export function useDeck(initial: DeckRow[]) {
  const [rows, setRows] = useState(initial);
  const reload = useCallback(async () => {
    const { data } = await createClient().rpc("att_on_deck");
    if (Array.isArray(data)) setRows(data as DeckRow[]);
  }, []);
  useAttendancePing(reload);
  // The page may have been kept from before a scan on another page: check right away.
  useOnReturn(reload);
  return { rows, reload };
}

// ------------------------------------------------------------------ the big button

/** Is the meeting check-in window open right now (browser clock; server answer before hydration)? */
export function useWindowOpen(w: MeetingWindow | null): boolean {
  const now = useNow();
  if (!w) return false;
  if (!now) return w.open;
  return Date.parse(w.opens_at) <= now && now <= Date.parse(w.closes_at);
}

type Current = { id: string; started_at: string; online: boolean; kind: "meeting" | "tracked" } | null;

export function CheckCard({ me, deck: initialDeck, canOthers, kioskOnly, onlineToday, meeting, photoMode, needsNote, fmt = "d2", celebrate }: {
  celebrate: Celebrate;
  fmt?: HoursFormat;
  me: { id: string; name: string; avatar: DeckRow["avatar_config"]; photoUrl: string | null; isStudent: boolean };
  deck: DeckRow[];
  canOthers: boolean;
  kioskOnly: boolean;
  onlineToday: boolean;
  meeting: MeetingWindow | null;
  photoMode: PhotoMode;
  needsNote: NeedsNote[];
}) {
  const { rows, reload } = useDeck(initialDeck);
  const mine = rows.find((r) => r.member_id === me.id);
  const mineId = mine?.session_id ?? null;
  const [optimistic, setOptimistic] = useState<Current | undefined>(undefined);
  const current: Current = optimistic !== undefined ? optimistic : mine ? { id: mine.session_id, started_at: mine.started_at, online: mine.online, kind: mine.kind ?? "meeting" } : null;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [online, setOnline] = useState(false);
  const [writeUp, setWriteUp] = useState<NeedsNote | null>(null);
  const [justIn, setJustIn] = useState(false);
  /** The next change to my hours comes from a button on this page. */
  const acted = useRef(false);
  const windowOpen = useWindowOpen(meeting);
  // Started or stopped somewhere else (the scan page, the kiosk): the old message no longer holds, and
  // this week's hours and the notes to write come from the server.
  const router = useRouter();
  const known = useRef(mineId);
  useEffect(() => {
    if (known.current === mineId) return;
    known.current = mineId;
    if (acted.current) { acted.current = false; return; }
    setMsg(null);
    setJustIn(false);
    router.refresh();
  }, [mineId, router]);
  const blocked = me.isStudent && kioskOnly && windowOpen && !onlineToday && !online;

  const act = async (action: "in" | "out") => {
    setBusy(true);
    setMsg(null);
    const { data, error } = await createClient().rpc("att_check", { p_action: action, p_online: online });
    setBusy(false);
    if (error) { setMsg({ text: error.message, bad: true }); return; }
    acted.current = true;
    const r = data as { kind?: "meeting" | "tracked"; session?: { id: string; started_at: string; ended_at: string | null; online: boolean }; closed_tracked?: { id: string; started_at: string; ended_at: string } | null; dropped?: boolean; already?: boolean; minutes?: number; meeting?: string | null };
    celebratePunch(action, r, { name: me.name, fmt, style: celebrate });
    setJustIn(action === "in");
    if (action === "in") {
      setOptimistic(r.session ? { id: r.session.id, started_at: r.session.started_at, online: r.session.online, kind: r.kind ?? "meeting" } : null);
      setMsg({ text: r.kind === "tracked" ? "Tracking your hours. Press Stop tracking when you're done." : `Welcome aboard${r.meeting ? `, you're checked in to ${r.meeting}` : ""}!` });
      if (r.closed_tracked) setWriteUp({ id: r.closed_tracked.id, started_at: r.closed_tracked.started_at, ended_at: r.closed_tracked.ended_at, note: null, review: "needs_note", review_note: null });
    } else {
      setOptimistic(null);
      if (r.dropped) setMsg({ text: "Stopped. That was under 2 minutes, so it wasn't counted." });
      else if (r.kind === "tracked" && r.session) {
        setMsg({ text: `Stopped after ${duration((r.minutes ?? 0) * 60000, fmt)}.` });
        setWriteUp({ id: r.session.id, started_at: r.session.started_at, ended_at: r.session.ended_at, note: null, review: "needs_note", review_note: null });
      } else setMsg({ text: `Checked out. ${duration((r.minutes ?? 0) * 60000, fmt)} today. See you next time!` });
    }
    await reload();
    setOptimistic(undefined);
  };

  const green = "text-[#15803d] [[data-portal-theme=dark]_&]:text-[#7fc48c]";
  const indigo = "text-[#4338ca] [[data-portal-theme=dark]_&]:text-[#a5b4fc]";
  const bigBtn = "min-h-[88px] w-full rounded-xl px-6 sm:w-auto sm:min-w-[220px] sm:px-8 text-2xl font-extrabold text-white shadow-md disabled:opacity-50";
  const tracking = current?.kind === "tracked";
  const others = needsNote.filter((n) => n.id !== writeUp?.id);

  return (
    <div className="space-y-5">
      <section className={`portal-surface flex flex-wrap items-center gap-5 rounded-2xl border-2 bg-[color:var(--p-surface)] p-5 ${
        current ? (tracking ? "border-[#4338ca] bg-[linear-gradient(90deg,#4338ca1f,transparent_70%)]" : "border-[#15803d] bg-[linear-gradient(90deg,#15803d1f,transparent_70%)]")
          : "border-[color:var(--p-border)]"}`}>
        <Avatar seed={me.id} config={me.avatar} photoUrl={me.photoUrl} size={72} name={me.name} />
        <div className="min-w-0 flex-1 basis-[200px]">
          {current ? (
            <>
              <div className={`font-mono text-[0.7rem] font-bold uppercase tracking-[0.14em] ${tracking ? indigo : green}`}>
                ● {tracking ? "Tracking hours" : "You're on deck"}{current.online ? " · online" : ""}
              </div>
              <div className="font-display text-2xl font-extrabold text-[color:var(--p-text)]">Since {clock(current.started_at)}</div>
              <Ticker since={current.started_at} className={`text-3xl font-semibold ${tracking ? indigo : green}`} />
              <div className="mt-1 text-sm text-[color:var(--p-text-muted)]">
                {tracking ? (
                  windowOpen && meeting ? <>Check-in for <b>{meeting.title}</b> is open. Checking in stops tracking.</> : "Outside meeting time: you'll write a short note when you stop, and it counts once approved."
                ) : (
                  <Link href={`/portal/attendance/fix?kind=in&current=1`} className="underline underline-offset-2">I got here earlier</Link>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="font-mono text-[0.7rem] uppercase tracking-[0.14em] text-[color:var(--p-text-muted)]">
                {windowOpen && meeting ? <span className={green}>● Check-in open · {meeting.title}</span> : "Not tracking"}
              </div>
              <div className="font-display text-2xl font-extrabold text-[color:var(--p-text)]">Hi, {me.name.split(" ")[0]}</div>
              <p className="mt-1 max-w-md text-sm text-[color:var(--p-text-muted)]">
                {windowOpen && meeting
                  ? <>{meeting.title} runs {clock(meeting.starts_at)}–{clock(meeting.ends_at)}. Check in until {clock(meeting.closes_at)}{me.isStudent ? "; after that, ask for the time with Fix a time" : ""}.</>
                  : meeting
                    ? <>Check-in for {meeting.title} opens at {clock(meeting.opens_at)}. Working outside a meeting? Track your hours; you&apos;ll add a short note and it counts once approved.</>
                    : <>Working outside a meeting? Track your hours; you&apos;ll add a short note when you stop and it counts once approved.</>}
              </p>
              {blocked && <p className="mt-1 max-w-md text-sm font-semibold text-[color:var(--p-text)]">Students check in to meetings by scanning the kiosk QR code.</p>}
              <label className="mt-2 inline-flex items-center gap-2 text-sm text-[color:var(--p-text-muted)]">
                <input type="checkbox" checked={online} onChange={(e) => setOnline(e.target.checked)} className="size-4 accent-[color:var(--p-cta-bg)]" />
                I&apos;m joining online
              </label>
            </>
          )}
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto">
          {current && !tracking && (
            <button type="button" disabled={busy} onClick={() => act("out")} className={`${bigBtn} bg-[#6b1e2a] hover:bg-[#3f0f1a]`}>{busy ? "…" : "Check out"}</button>
          )}
          {tracking && windowOpen && (
            <button type="button" disabled={busy} onClick={() => act("in")} className={`${bigBtn} bg-[#15803d] hover:bg-[#126b33]`}>{busy ? "…" : "Check in"}</button>
          )}
          {tracking && (
            <button type="button" disabled={busy} onClick={() => act("out")}
              className={windowOpen ? "rounded-lg border-2 border-[#4338ca] px-4 py-2 font-bold text-[#4338ca] [[data-portal-theme=dark]_&]:text-[#a5b4fc]" : `${bigBtn} bg-[#4338ca] hover:bg-[#312e81]`}>
              {busy ? "…" : "Stop tracking"}
            </button>
          )}
          {!current && (windowOpen ? (
            <button type="button" disabled={busy || blocked} onClick={() => act("in")} className={`${bigBtn} bg-[#15803d] hover:bg-[#126b33]`}>{busy ? "…" : "Check in"}</button>
          ) : (
            <button type="button" disabled={busy} onClick={() => act("in")} className={`${bigBtn} bg-[#4338ca] hover:bg-[#312e81]`}>{busy ? "…" : "Start tracking hours"}</button>
          ))}
          <Link href={`/portal/here?scan=${current && !tracking ? "out" : "in"}`} prefetch={false}
            className="rounded-lg border-2 border-[color:var(--p-border-strong)] px-4 py-2 text-center text-sm font-bold text-[color:var(--p-text)]! no-underline">
            {current && !tracking ? "Scan to check out" : "Scan to check in"}
          </Link>
        </div>
        {msg && <p role="status" className={`w-full text-sm ${msg.bad ? "text-[color:var(--p-error-text)]" : "text-[color:var(--p-text)]"}`}>{msg.text}</p>}
        <UndoCheck seen={current?.id ?? ""} onUndone={async (what, now) => {
          acted.current = true;
          setWriteUp(null);
          setJustIn(false);
          setMsg({ text: undoneText(what, now) });
          await reload();
        }} />
        {justIn && current && <TasksToday />}
        {writeUp && (
          <div className="w-full border-t border-[color:var(--p-border)] pt-4">
            <NoteForm uid={me.id} session={writeUp} photoMode={photoMode} autoFocus fmt={fmt} />
          </div>
        )}
      </section>
      <NeedsNoteList uid={me.id} items={others} photoMode={photoMode} fmt={fmt} />
      <DeckPanel rows={rows} canOthers={canOthers} onChange={reload} meId={me.id} />
    </div>
  );
}

// ------------------------------------------------------------------ on deck grid

export function DeckTile({ r, size = 48, large = false, children }: { r: Pick<DeckRow, "member_id" | "name" | "avatar_config" | "subteams" | "started_at" | "online"> & { kind?: string }; size?: number; large?: boolean; children?: React.ReactNode }) {
  const color = subteamColor(r.subteams?.[0]);
  if (large) {
    // Kiosk tile: bigger type, rounded card, "Online" chip for remote people.
    return (
      <div className={`portal-surface relative flex flex-col items-center overflow-hidden rounded-2xl border px-3 pb-4 pt-5 text-center shadow-sm ${r.online ? "border-dashed border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] bg-[linear-gradient(#c9a24b33,#c9a24b33)]" : "border-[color:var(--p-border)] bg-[color:var(--p-surface)]"}`}>
        {!r.online && <span className="absolute inset-x-0 top-0 h-1.5" style={{ background: color }} aria-hidden />}
        <Avatar seed={r.member_id} config={r.avatar_config} size={size} name={r.name} />
        <div className="mt-2 line-clamp-1 text-lg font-bold text-[color:var(--p-text)]">{r.name}{r.online ? " 💻" : ""}</div>
        <Ticker since={r.started_at} className="font-mono text-xl font-semibold tabular-nums text-[color:var(--p-accent)]" />
        {r.kind === "tracked" && <span className="font-mono text-[0.6rem] uppercase tracking-[0.12em] text-[color:var(--p-text-muted)]">tracking hours</span>}
        {r.online ? (
          <span className="mt-1.5 rounded-full bg-[color:var(--p-hint-bg)] px-3 py-0.5 text-sm font-bold text-[color:var(--p-text)]">Online</span>
        ) : r.subteams?.[0] ? (
          <span className="mt-1.5 rounded-full px-3 py-0.5 text-sm font-bold [[data-portal-theme=dark]_&]:!text-[color:var(--p-text)]" style={{ background: `${color}2e`, color }}>{r.subteams[0]}</span>
        ) : null}
        {children}
      </div>
    );
  }
  return (
    <div className={`portal-surface relative flex min-w-0 flex-col items-center overflow-hidden rounded-xl border p-3 pt-4 text-center ${r.online ? "border-dashed border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] bg-[linear-gradient(#4338ca14,#4338ca14)]" : "border-[color:var(--p-border)] bg-[color:var(--p-surface)]"}`}>
      <span className="absolute inset-x-0 top-0 h-1" style={{ background: color }} aria-hidden />
      <Avatar seed={r.member_id} config={r.avatar_config} size={size} name={r.name} />
      <div className="mt-1.5 line-clamp-1 text-sm font-semibold text-[color:var(--p-text)]">{r.name}{r.online ? " 💻" : ""}</div>
      <Ticker since={r.started_at} className="text-sm font-semibold text-[color:var(--p-accent)]" />
      {r.kind === "tracked" && <span className="font-mono text-[0.55rem] uppercase tracking-[0.12em] text-[color:var(--p-text-muted)]">tracking hours</span>}
      {r.subteams?.[0] && (
        <span className="mt-1 max-w-full truncate rounded-full px-2 py-0.5 font-mono text-[0.58rem] uppercase tracking-[0.08em]" style={{ background: `${color}22`, color }}>
          {r.subteams[0]}
        </span>
      )}
      {children}
    </div>
  );
}

function DeckPanel({ rows, canOthers, onChange, meId }: { rows: DeckRow[]; canOthers: boolean; onChange: () => void; meId: string }) {
  const adults = rows.filter((r) => r.role !== "student");
  const students = rows.filter((r) => r.role === "student");
  const online = rows.filter((r) => r.online).length;
  const [err, setErr] = useState<string | null>(null);
  const out = async (id: string) => {
    setErr(null);
    const { error } = await createClient().rpc("att_check_other", { p_member: id, p_action: "out" });
    if (error) setErr(error.message); else onChange();
  };
  const outAll = async () => {
    if (!window.confirm("Check out everyone who is still on deck?")) return;
    const { error } = await createClient().rpc("att_check_out_all");
    if (error) setErr(error.message); else onChange();
  };
  return (
    <section className={`${box} p-5`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-xl font-bold text-[color:var(--p-text)]">
          On deck now{" "}
          <span className="ml-1 inline-block rounded-full bg-[color:var(--p-hint-bg)] px-2.5 py-0.5 align-middle font-body text-sm font-semibold text-[color:var(--p-accent)]">
            {students.length} students · {adults.length} adults{online ? ` · ${online} online` : ""}
          </span>
        </h2>
        <div className="flex items-center gap-3">
          {canOthers && rows.length > 0 && (
            <button type="button" onClick={outAll} className="rounded border border-[color:var(--p-border-strong)] px-2 py-1 text-xs text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)]">
              Check everyone out
            </button>
          )}
          <span className="font-mono text-[0.62rem] uppercase tracking-[0.14em] text-[color:var(--p-text-faint)]">● Live</span>
        </div>
      </div>
      {err && <p className="mt-2 text-sm text-[color:var(--p-error-text)]">{err}</p>}
      {!rows.length && <p className="mt-4 text-sm text-[color:var(--p-text-muted)]">Nobody is checked in right now.</p>}
      {[["Mentors & volunteers", adults], ["Students", students]].map(([label, list]) =>
        (list as DeckRow[]).length ? (
          <div key={label as string} className="mt-4">
            <div className="mb-2 font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-text-muted)]">{label as string}</div>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(7.25rem,1fr))] gap-3">
              {(list as DeckRow[]).map((r) => (
                <DeckTile key={r.session_id} r={r}>
                  {canOthers && r.member_id !== meId && (
                    <button type="button" onClick={() => out(r.member_id)}
                      className="mt-1.5 text-[0.65rem] text-[color:var(--p-text-faint)] underline underline-offset-2 hover:text-[color:var(--p-accent)]">
                      Check out
                    </button>
                  )}
                </DeckTile>
              ))}
            </div>
          </div>
        ) : null,
      )}
    </section>
  );
}
