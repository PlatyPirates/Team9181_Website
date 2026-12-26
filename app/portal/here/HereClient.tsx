"use client";
// Phone check-in after scanning a kiosk (or typing its code). Talks to Supabase
// directly; the pass proves the phone was at the kiosk in the last 10 minutes.
import { useState } from "react";
import Link from "next/link";
import { createClient } from "@/utils/supabase/client";
import Avatar from "@/components/profile/Avatar";
import { CODE_ALPHABET, clock, duration, type HoursFormat, type MeetingWindow } from "@/lib/attendance";
import TasksToday from "@/components/TasksToday";
import type { AvatarConfig } from "@/lib/profile";
import { Ticker, useWindowOpen } from "@/app/portal/attendance/_components/live";
import { NoteForm, type NeedsNote, type PhotoMode } from "@/app/portal/attendance/_components/track";

export function HereClient({ me, pass: pass0, open, expired, meeting, photoMode, fmt = "d2" }: {
  fmt?: HoursFormat;
  me: { id: string; name: string; avatar: AvatarConfig | null };
  pass: string | null;
  open: { started_at: string; kind: "meeting" | "tracked" } | null;
  expired: boolean;
  meeting: MeetingWindow | null;
  photoMode: PhotoMode;
}) {
  const windowOpen = useWindowOpen(meeting);
  const [writeUp, setWriteUp] = useState<NeedsNote | null>(null);
  const [pass, setPass] = useState(pass0);
  const [code, setCode] = useState("");
  const [session, setSession] = useState(open);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(expired ? { text: "That code already changed. Type the one on the kiosk screen now.", bad: true } : null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const submitCode = async () => {
    setBusy(true);
    const { data, error } = await createClient().rpc("att_kiosk_pass", { p_code: code });
    setBusy(false);
    const r = data as { ok?: boolean; pass?: string; error?: string } | null;
    if (error || !r?.ok || !r.pass) { setMsg({ text: r?.error ?? error?.message ?? "That code didn't work.", bad: true }); return; }
    setPass(r.pass);
    setMsg(null);
  };
  const act = async (action: "in" | "out") => {
    setBusy(true);
    const { data, error } = await createClient().rpc("att_check", { p_action: action, p_online: false, p_pass: pass });
    setBusy(false);
    if (error) { setMsg({ text: error.message, bad: true }); return; }
    const r = data as { kind?: "meeting" | "tracked"; session?: { id: string; started_at: string; ended_at: string | null }; closed_tracked?: { id: string; started_at: string; ended_at: string } | null; dropped?: boolean; minutes?: number; meeting?: string | null };
    setDone(true);
    const kind = r.kind ?? "meeting";
    if (action === "in") {
      setSession(r.session ? { started_at: r.session.started_at, kind } : { started_at: new Date().toISOString(), kind });
      setMsg({ text: kind === "tracked" ? "Tracking your hours (outside meeting time). Scan again or use Attendance to stop." : `You're on deck${r.meeting ? ` for ${r.meeting}` : ""}. Welcome aboard!` });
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

  return (
    <div className="mx-auto max-w-md px-5 py-8 text-center">
      <div className="flex justify-center"><Avatar seed={me.id} config={me.avatar} size={84} name={me.name} /></div>
      <h1 className="mt-3 font-display text-3xl font-extrabold text-[color:var(--p-text)]">Hi, {me.name.split(" ")[0]}</h1>
      <p className="mt-1 text-sm text-[color:var(--p-text-muted)]">
        {session ? <>{session.kind === "tracked" ? "Tracking hours" : "On deck"} since {clock(session.started_at)} · <Ticker since={session.started_at} /></> : windowOpen && meeting ? `Check-in for ${meeting.title} is open.` : "Not checked in. Outside meeting time, hours are tracked and need a short note and approval."}
      </p>

      {!pass ? (
        <form onSubmit={(e) => { e.preventDefault(); submitCode(); }} className="mt-6 space-y-3">
          <label className="block text-sm font-semibold text-[color:var(--p-text)]" htmlFor="kcode">Type the code on the kiosk screen</label>
          <input id="kcode" value={code} autoFocus autoComplete="off" autoCapitalize="characters" inputMode="text" maxLength={7}
            onChange={(e) => setCode(e.target.value.toUpperCase().split("").filter((c) => CODE_ALPHABET.includes(c) || c === "-").join(""))}
            className="portal-surface w-full rounded-xl border-2 border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] px-4 py-4 text-center font-mono text-3xl font-bold uppercase tracking-[0.3em] text-[color:var(--p-text)]"
            placeholder="ABC-123" />
          <button type="submit" disabled={busy || code.replace("-", "").length < 6}
            className="w-full rounded-xl bg-[color:var(--p-cta-bg)] py-4 text-lg font-bold text-[color:var(--p-cta-text)] disabled:opacity-50">Continue</button>
        </form>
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

      {writeUp && <div className="mt-5 text-left"><NoteForm uid={me.id} session={writeUp} photoMode={photoMode} autoFocus fmt={fmt} /></div>}
      {msg && <p role="status" className={`mt-5 text-base ${msg.bad ? "text-[color:var(--p-error-text)]" : "font-semibold text-[color:var(--p-text)]"}`}>{msg.text}</p>}
      {done && session && <div className="mt-5"><TasksToday /></div>}
      <div className="mt-8 flex justify-center gap-5 text-sm">
        <Link href="/portal/attendance">Attendance</Link>
        <Link href="/portal/attendance/fix">Fix a time</Link>
      </div>
    </div>
  );
}
