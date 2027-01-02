"use client";
// Phone check-in after scanning a kiosk (or typing its code). Talks to Supabase
// directly; the pass proves the phone was at the kiosk in the last 10 minutes.
import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { createClient } from "@/utils/supabase/client";
import Avatar from "@/components/profile/Avatar";
import { CODE_ALPHABET, clock, dayLabel, duration, type Celebrate, type HoursFormat, type MeetingWindow } from "@/lib/attendance";
import { celebratePunch } from "@/lib/celebrate";
import TasksToday from "@/components/TasksToday";
import { useOnReturn, useVisit } from "@/lib/use-on-return";
import type { AvatarConfig } from "@/lib/profile";
import { Ticker, useWindowOpen } from "@/app/portal/attendance/_components/live";
import { UndoCheck, undoneText } from "@/app/portal/attendance/_components/undo";
import { NoteForm, type NeedsNote, type PhotoMode } from "@/app/portal/attendance/_components/track";

const CameraScanner = dynamic(() => import("@/app/portal/inventory/_components/Scanner"), { ssr: false });

type Punch = {
  kind?: "meeting" | "tracked"; session?: { id: string; started_at: string; ended_at: string | null };
  closed_tracked?: { id: string; started_at: string; ended_at: string } | null; dropped?: boolean; minutes?: number; meeting?: string | null; already?: boolean;
};
/** From att_auto_scan(): what the scan did by itself. closed: an old check-in it had to close first. */
type AutoScan = Punch & { action: "in" | "out" | "none"; after_end?: boolean; closed?: { started_at: string; ended_at: string } | null };

type Props = {
  fmt?: HoursFormat;
  me: { id: string; name: string; avatar: AvatarConfig | null };
  pass: string | null;
  open: { started_at: string; kind: "meeting" | "tracked" } | null;
  expired: boolean;
  meeting: MeetingWindow | null;
  photoMode: PhotoMode;
  /** A Lead has auto check-in and check-out on for the team. */
  auto: boolean;
  celebrate: Celebrate;
  /** Opened with "Scan to check in" or "Scan to check out": start the camera, and do that once the code is read. */
  scan?: "in" | "out";
};

/** A pass is kiosk.expiry.signature; the database checks it for real. */
const passOver = (pass: string) => Number(pass.split(".")[1]) * 1000 <= Date.now();

/** Starts over on every visit, so coming back always opens the scanner instead of how the last scan ended. */
export function HereClient(props: Props) {
  return <Here key={useVisit()} {...props} />;
}

function Here({ me, pass: pass0, open, expired, meeting, photoMode, fmt = "d2", auto, celebrate, scan }: Props) {
  const windowOpen = useWindowOpen(meeting);
  const [writeUp, setWriteUp] = useState<NeedsNote | null>(null);
  const [pass, setPass] = useState(pass0);
  const [code, setCode] = useState("");
  const [camera, setCamera] = useState(!!scan);
  const [round, setRound] = useState(0);
  const [session, setSession] = useState(open);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(expired ? { text: "That code already changed. Type the one on the kiosk screen now.", bad: true } : null);
  const [checking, setChecking] = useState(auto && !!pass0);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  // Goes up with every scan and button press, so an older answer about my hours can't replace a newer one.
  const step = useRef(0);

  // What the page was sent, or was left showing, can be out of date: ask what's running now.
  const sync = useCallback(async () => {
    const at = step.current;
    if (pass && !done && !checking && !busy && passOver(pass)) {
      setPass(null);
      setCode("");
      setCamera(true);
      setRound((n) => n + 1);
      setMsg({ text: "That scan is more than 10 minutes old. Scan the kiosk again." });
    }
    const { data, error } = await createClient().from("att_sessions").select("started_at, kind").eq("member_id", me.id).is("ended_at", null).maybeSingle();
    if (error || at !== step.current) return;
    const now = data as Props["open"];
    if (now?.kind === session?.kind && (now ? Date.parse(now.started_at) : 0) === (session ? Date.parse(session.started_at) : 0)) return;
    setSession(now);
    // It changed somewhere else, so the last message here no longer holds.
    if (done) { setDone(false); setMsg(null); }
  }, [pass, done, checking, busy, me.id, session]);
  useOnReturn(sync);

  const submitCode = async (typed: string) => {
    setBusy(true);
    const { data, error } = await createClient().rpc("att_kiosk_pass", { p_code: typed });
    setBusy(false);
    const r = data as { ok?: boolean; pass?: string; error?: string } | null;
    if (error || !r?.ok || !r.pass) { setMsg({ text: r?.error ?? error?.message ?? "That code didn't work.", bad: true }); setRound((n) => n + 1); return; }
    setPass(r.pass);
    setMsg(null);
    setCamera(false);
    setChecking(true);
    if (auto) { const did = await autoScan(r.pass); if (did) { setChecking(false); return; } }
    // They pressed "Scan to check in / out", so that press counts as the button's.
    if (scan === "in" && windowOpen && session?.kind !== "meeting") await act("in", r.pass);
    else if (scan === "out" && session?.kind === "meeting") await act("out", r.pass);
    setChecking(false);
  };
  /** The kiosk's QR code is a link ending in /here/ABC123. */
  const scanned = (text: string) => {
    const c = /\/here\/([A-Za-z0-9]{6})\/?$/.exec(text.trim())?.[1];
    if (c) { submitCode(c); return; }
    setMsg({ text: "That isn't the kiosk's code. Point the camera at the QR code on the kiosk screen.", bad: true });
    setRound((n) => n + 1);
  };
  const act = async (action: "in" | "out", p = pass) => {
    step.current++;
    setBusy(true);
    const { data, error } = await createClient().rpc("att_check", { p_action: action, p_online: false, p_pass: p });
    setBusy(false);
    if (error) { setMsg({ text: error.message, bad: true }); return; }
    show(action, data as Punch);
  };
  const show = (action: "in" | "out", r: Punch, before = "", byScan = false) => {
    step.current++;
    celebratePunch(action, r, { name: me.name, auto: byScan, fmt, style: celebrate });
    setDone(true);
    const kind = r.kind ?? "meeting";
    if (action === "in") {
      setSession(r.session ? { started_at: r.session.started_at, kind } : { started_at: new Date().toISOString(), kind });
      setMsg({ text: before + (kind === "tracked" ? "Tracking your hours (outside meeting time). Scan again or use Attendance to stop." : `You're on deck${r.meeting ? ` for ${r.meeting}` : ""}. Welcome aboard!`) });
      if (r.closed_tracked) setWriteUp({ id: r.closed_tracked.id, started_at: r.closed_tracked.started_at, ended_at: r.closed_tracked.ended_at, note: null, review: "needs_note", review_note: null });
    } else {
      setSession(null);
      if (r.dropped) setMsg({ text: "Stopped. Under 2 minutes, so it wasn't counted." });
      else if (kind === "tracked" && r.session) {
        setMsg({ text: `Stopped after ${duration((r.minutes ?? 0) * 60000, fmt)}. Add a short note so it can be approved.` });
        setWriteUp({ id: r.session.id, started_at: r.session.started_at, ended_at: r.session.ended_at, note: null, review: "needs_note", review_note: null });
      } else setMsg({ text: `Checked out after ${duration((r.minutes ?? 0) * 60000, fmt)}. See you next time!` });
    }
  };
  // Tries once per scan. The database decides (times, the member's own choice, and whether this
  // scan already did something); anything else, a failed call included, leaves the usual buttons.
  const autoScan = async (p: string) => {
    step.current++;
    const { data } = await createClient().rpc("att_auto_scan", { p_pass: p });
    const r = data as AutoScan | null;
    if (!r) return false;
    const before = r.closed ? `You were still checked in from ${dayLabel(r.closed.started_at)}, so that was closed at ${clock(r.closed.ended_at)}. ` : "";
    if (r.action !== "none") show(r.action, r, before, true);
    else if (r.closed) { step.current++; setSession(null); setMsg({ text: before.trim() }); }
    return r.action !== "none";
  };
  const tried = useRef(false);
  useEffect(() => {
    if (!auto || !pass0 || tried.current) return;
    tried.current = true;
    autoScan(pass0).finally(() => setChecking(false));
  });

  return (
    <div className="mx-auto max-w-md px-5 py-8 text-center">
      <div className="flex justify-center"><Avatar seed={me.id} config={me.avatar} size={84} name={me.name} /></div>
      <h1 className="mt-3 font-display text-3xl font-extrabold text-[color:var(--p-text)]">Hi, {me.name.split(" ")[0]}</h1>
      <p className="mt-1 text-sm text-[color:var(--p-text-muted)]">
        {session ? <>{session.kind === "tracked" ? "Tracking hours" : "On deck"} since {clock(session.started_at)} · <Ticker since={session.started_at} /></> : windowOpen && meeting ? `Check-in for ${meeting.title} is open.` : "Not checked in. Outside meeting time, hours are tracked and need a short note and approval."}
      </p>

      {!pass ? (
        <form onSubmit={(e) => { e.preventDefault(); submitCode(code); }} className="mt-6 space-y-3">
          {camera ? (
            <>
              <p className="text-sm font-semibold text-[color:var(--p-text)]">Point the camera at the QR code on the kiosk screen</p>
              <CameraScanner key={round} onScan={scanned} />
            </>
          ) : (
            <button type="button" onClick={() => { setMsg(null); setCamera(true); }} className="w-full rounded-xl border-2 border-[color:var(--p-border-strong)] py-3 text-base font-bold text-[color:var(--p-text)]">
              Scan with the camera
            </button>
          )}
          <label className="block text-sm font-semibold text-[color:var(--p-text)]" htmlFor="kcode">{camera ? "Or type" : "Type"} the code on the kiosk screen</label>
          <input id="kcode" value={code} autoFocus={!camera} autoComplete="off" autoCapitalize="characters" inputMode="text" maxLength={7}
            onChange={(e) => setCode(e.target.value.toUpperCase().split("").filter((c) => CODE_ALPHABET.includes(c) || c === "-").join(""))}
            className="portal-surface w-full rounded-xl border-2 border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] px-4 py-4 text-center font-mono text-3xl font-bold uppercase tracking-[0.3em] text-[color:var(--p-text)]"
            placeholder="ABC-123" />
          <button type="submit" disabled={busy || code.replace("-", "").length < 6}
            className="w-full rounded-xl bg-[color:var(--p-cta-bg)] py-4 text-lg font-bold text-[color:var(--p-cta-text)] disabled:opacity-50">Continue</button>
        </form>
      ) : checking ? (
        <p role="status" className="mt-6 text-base font-semibold text-[color:var(--p-text)]">One moment…</p>
      ) : !done ? (
        <div className="mt-6 grid gap-3">
          <button type="button" disabled={busy || (!!session && !(session.kind === "tracked" && windowOpen))} onClick={() => act("in")}
            className={`min-h-[96px] rounded-2xl text-3xl font-extrabold text-white shadow-md disabled:opacity-35 ${windowOpen ? "bg-[#15803d] hover:bg-[#126b33]" : "bg-[#4338ca] hover:bg-[#312e81]"}`}>
            {windowOpen ? "Check in" : "Start tracking"}
          </button>
          <button type="button" disabled={busy || !session} onClick={() => act("out")}
            className="min-h-[96px] rounded-2xl bg-[#6b1e2a] text-3xl font-extrabold text-white shadow-md hover:bg-[#3f0f1a] disabled:opacity-35">
            {session?.kind === "tracked" ? "Stop tracking" : "Check out"}
          </button>
        </div>
      ) : null}

      {msg && <p role="status" className={`mt-5 text-base ${msg.bad ? "text-[color:var(--p-error-text)]" : "font-semibold text-[color:var(--p-text)]"}`}>{msg.text}</p>}
      {pass && !checking && done && session?.kind === "meeting" && (
        <p className="mt-3 text-sm"><Link href="/portal/attendance/fix?kind=in&current=1">I got here earlier</Link></p>
      )}
      {pass && !checking && (
        <div className="mt-5">
          <UndoCheck seen={`${done}-${session?.started_at ?? ""}`} onUndone={(what, now) => {
            step.current++;
            setSession(now);
            setDone(false);
            setWriteUp(null);
            setMsg({ text: undoneText(what, now) });
          }} />
        </div>
      )}
      {writeUp && <div className="mt-5 text-left"><NoteForm uid={me.id} session={writeUp} photoMode={photoMode} autoFocus fmt={fmt} /></div>}
      {done && session && <div className="mt-5"><TasksToday /></div>}
      <div className="mt-8 flex justify-center gap-5 text-sm">
        <Link href="/portal/attendance">Attendance</Link>
        <Link href="/portal/attendance/fix">Fix a time</Link>
      </div>
    </div>
  );
}
