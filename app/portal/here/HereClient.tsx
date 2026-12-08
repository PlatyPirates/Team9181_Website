"use client";
// Phone check-in after scanning a kiosk (or typing its code). Talks to Supabase
// directly; the pass proves the phone was at the kiosk in the last 10 minutes.
import { useState } from "react";
import Link from "next/link";
import { createClient } from "@/utils/supabase/client";
import Avatar from "@/components/profile/Avatar";
import { CODE_ALPHABET, clock, duration } from "@/lib/attendance";
import type { AvatarConfig } from "@/lib/profile";
import { Ticker } from "@/app/portal/attendance/_components/live";

export function HereClient({ me, pass: pass0, open, expired }: {
  me: { id: string; name: string; avatar: AvatarConfig | null };
  pass: string | null;
  open: { started_at: string } | null;
  expired: boolean;
}) {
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
    const r = data as { session?: { started_at: string }; dropped?: boolean; minutes?: number };
    setDone(true);
    if (action === "in") { setSession(r.session ?? { started_at: new Date().toISOString() }); setMsg({ text: "You're on deck. Welcome aboard!" }); }
    else { setSession(null); setMsg({ text: r.dropped ? "Checked out. Under 2 minutes, so it wasn't counted." : `Checked out after ${duration((r.minutes ?? 0) * 60000)}. See you next time!` }); }
  };

  return (
    <div className="mx-auto max-w-md px-5 py-8 text-center">
      <div className="flex justify-center"><Avatar seed={me.id} config={me.avatar} size={84} name={me.name} /></div>
      <h1 className="mt-3 font-display text-3xl font-extrabold text-[color:var(--p-text)]">Hi, {me.name.split(" ")[0]}</h1>
      <p className="mt-1 text-sm text-[color:var(--p-text-muted)]">
        {session ? <>On deck since {clock(session.started_at)} · <Ticker since={session.started_at} /></> : "You're checked out."}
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
          <button type="button" disabled={busy || !!session} onClick={() => act("in")}
            className={`min-h-[96px] rounded-2xl text-3xl font-extrabold text-white shadow-md disabled:opacity-35 ${session ? "bg-[#15803d]/60" : "bg-[#15803d] hover:bg-[#126b33]"}`}>
            Check in
          </button>
          <button type="button" disabled={busy || !session} onClick={() => act("out")}
            className="min-h-[96px] rounded-2xl bg-[#6b1e2a] text-3xl font-extrabold text-white shadow-md hover:bg-[#3f0f1a] disabled:opacity-35">
            Check out
          </button>
        </div>
      ) : null}

      {msg && <p role="status" className={`mt-5 text-base ${msg.bad ? "text-[color:var(--p-error-text)]" : "font-semibold text-[color:var(--p-text)]"}`}>{msg.text}</p>}
      <div className="mt-8 flex justify-center gap-5 text-sm">
        <Link href="/portal/attendance">Attendance</Link>
        <Link href="/portal/attendance/fix">Fix a time</Link>
      </div>
    </div>
  );
}
