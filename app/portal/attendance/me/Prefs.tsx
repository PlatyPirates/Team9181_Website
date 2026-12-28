"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { savePin, setAlerts, setAuto, setHidden, setQuiet, type ActionState } from "../actions";
import { btnGhost, btnSmall, inputCls, muted, panel, sectionTitle } from "../_components/kit";

export function PinCard({ hasPin }: { hasPin: boolean }) {
  const [state, submit, pending] = useKeptActionState<ActionState>(savePin, {});
  return (
    <form onSubmit={submit} className={panel}>
      <h2 className={sectionTitle}>Kiosk PIN</h2>
      <p className={`mt-1 text-sm ${muted}`}>
        At the kiosk you can tap <b>Find my name</b> instead of scanning. When a PIN is needed there, you type this one.
        {hasPin ? " You have a PIN set." : " You don't have one yet."}
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <input name="pin" inputMode="numeric" pattern="\d{4}" maxLength={4} placeholder="4 digits" autoComplete="off" className={`${inputCls} max-w-[120px] font-mono tracking-[0.3em]`} />
        <input name="pin2" inputMode="numeric" pattern="\d{4}" maxLength={4} placeholder="again" autoComplete="off" className={`${inputCls} max-w-[120px] font-mono tracking-[0.3em]`} />
        <button type="submit" disabled={pending} className={btnSmall}>{hasPin ? "Change PIN" : "Set PIN"}</button>
        {hasPin && <button type="submit" name="clear" value="1" formNoValidate disabled={pending} className={btnGhost}>Remove</button>}
      </div>
      {state.error && <p className="mt-2 text-sm text-[color:var(--p-error-text)]">{state.error}</p>}
      {state.ok && <p className="mt-2 text-sm text-[color:var(--p-text)]">{state.message}</p>}
    </form>
  );
}

export function PrefsCard({ canHide, hidden, email, push, auto, quiet }: {
  canHide: boolean; hidden: boolean; email: boolean; push: boolean;
  /** Null while a Lead has auto check-in off for the team. */
  auto: { in: boolean; out: boolean } | null;
  /** Null for everyone but Team Admins. */
  quiet: boolean | null;
}) {
  const [h, setH] = useState(hidden);
  const [e, setE] = useState(email);
  const [p, setP] = useState(push);
  const [a, setA] = useState(auto);
  const [qt, setQt] = useState(!!quiet);
  const [msg, setMsg] = useState<string | null>(null);
  const [, start] = useTransition();
  const run = (fn: () => Promise<ActionState>) => start(async () => { const r = await fn(); setMsg(r.error ?? "Saved."); });
  const box = "size-4 accent-[color:var(--p-cta-bg)]";
  return (
    <section className={panel}>
      <h2 className={sectionTitle}>Settings</h2>
      <div className="mt-2 space-y-2 text-sm text-[color:var(--p-text)]">
        {canHide && (
          <label className="flex items-center gap-2">
            <input type="checkbox" className={box} checked={h} onChange={(x) => { setH(x.target.checked); run(() => setHidden(x.target.checked)); }} />
            Leave me off the leaderboard
          </label>
        )}
        {a && (
          <>
            <label className="flex items-start gap-2">
              <input type="checkbox" className={`${box} mt-0.5 shrink-0`} checked={a.in} onChange={(x) => { const n = { ...a, in: x.target.checked }; setA(n); run(() => setAuto(n.in, n.out)); }} />
              Check me in when I scan the QR code around the start of a meeting
            </label>
            <label className="flex items-start gap-2">
              <input type="checkbox" className={`${box} mt-0.5 shrink-0`} checked={a.out} onChange={(x) => { const n = { ...a, out: x.target.checked }; setA(n); run(() => setAuto(n.in, n.out)); }} />
              Check me out when I scan it near the end
            </label>
          </>
        )}
        {quiet !== null && (
          <label className="flex items-start gap-2">
            <input type="checkbox" className={`${box} mt-0.5 shrink-0`} checked={qt} onChange={(x) => { setQt(x.target.checked); run(() => setQuiet(x.target.checked)); }} />
            Don&apos;t alert anyone about my own time entry requests (Team Admin)
          </label>
        )}
        <div className={`pt-1 font-mono text-[0.62rem] uppercase tracking-[0.14em] ${muted}`}>Alerts (fixes decided, forgotten check-outs{canHide ? ", fixes to approve" : ""})</div>
        <label className="flex items-center gap-2">
          <input type="checkbox" className={box} checked={e} onChange={(x) => { setE(x.target.checked); run(() => setAlerts(x.target.checked, p)); }} /> Email
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" className={box} checked={p} onChange={(x) => { setP(x.target.checked); run(() => setAlerts(e, x.target.checked)); }} /> Phone push (<Link href="/portal/settings#phone" className="underline">set up in Settings</Link>)
        </label>
      </div>
      {msg && <p className={`mt-2 text-xs ${muted}`}>{msg}</p>}
    </section>
  );
}
