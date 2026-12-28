"use client";
import { useState, useTransition } from "react";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { dayLabel, clock, nowMs } from "@/lib/attendance";
import { createKiosk, kioskAction, setStaffPin, type ActionState } from "../actions";
import { Field, Pill, btnCta, btnGhost, btnSmall, inputCls, muted, panel, sectionTitle } from "../_components/kit";

export interface KioskRow {
  id: string; name: string; paired: boolean; pair_code: string | null; pair_expires: string | null; search_mode: string | null;
  has_staff_pin: boolean; paused: boolean; last_seen_at: string | null; revoked_at: string | null;
}

function PairCode({ code }: { code: string }) {
  return (
    <div className="mt-3 rounded-lg bg-[color:var(--p-hint-bg)] p-3 text-sm text-[color:var(--p-text)]">
      On the kiosk device, open <b>team9181.org/kiosk</b> and type this code within 15 minutes:
      <div className="mt-1 font-mono text-3xl font-extrabold tracking-[0.3em] text-[color:var(--p-accent)]">{code}</div>
      <p className={`mb-0 mt-1 ${muted}`}>To open it like an app, add that page to the Home Screen first and type the code in the new icon.</p>
    </div>
  );
}

export function NewKiosk() {
  const [state, submit, pending] = useKeptActionState<ActionState>(createKiosk, {});
  return (
    <form onSubmit={submit} className={panel}>
      <h2 className={sectionTitle}>Add a kiosk</h2>
      <p className={`mt-1 text-sm ${muted}`}>Any tablet, TV or laptop with a browser. It isn&apos;t signed in as anyone, so nobody&apos;s account is left open in the shop.</p>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <Field label="Name"><input name="name" placeholder="Shop TV" maxLength={60} className={inputCls} /></Field>
        <button type="submit" disabled={pending} className={btnCta}>Get a pairing code</button>
      </div>
      {state.error && <p className="mt-2 text-sm text-[color:var(--p-error-text)]">{state.error}</p>}
      {state.code && <PairCode code={state.code} />}
    </form>
  );
}

export function KioskCard({ k, teamMode }: { k: KioskRow; teamMode: string }) {
  const [pending, start] = useTransition();
  const [code, setCode] = useState<string | null>(k.pair_code);
  const [err, setErr] = useState<string | null>(null);
  const run = (op: Parameters<typeof kioskAction>[1], v?: string | null) => start(async () => {
    const r = await kioskAction(k.id, op, v);
    setErr(r.error ?? null);
    if (r.code) setCode(r.code);
  });
  const [pinState, pinSubmit, pinPending] = useKeptActionState<ActionState>(setStaffPin, {});
  const online = k.last_seen_at && nowMs() - Date.parse(k.last_seen_at) < 15 * 60000;
  const TEAM: Record<string, string> = { pin: "on with PIN", on: "on", off: "off" };
  return (
    <article className={`${panel} ${k.revoked_at ? "opacity-60" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-lg font-bold text-[color:var(--p-text)]">{k.name}</h3>
          <p className={`text-xs ${muted}`}>
            {k.revoked_at ? "Turned off" : k.paired ? (k.last_seen_at ? `Last seen ${dayLabel(k.last_seen_at)} ${clock(k.last_seen_at)}` : "Paired, not seen yet") : "Waiting to pair"}
          </p>
        </div>
        <div className="flex gap-1">
          {online && !k.revoked_at && <Pill tone="ok">online</Pill>}
          {k.paused && <Pill tone="warn">paused</Pill>}
        </div>
      </div>
      {code && !k.revoked_at && <PairCode code={code} />}
      {!k.revoked_at && (
        <>
          <div className="mt-3">
            <Field label="Find my name on this kiosk">
              <select value={k.search_mode ?? ""} disabled={pending} onChange={(e) => run("mode", e.target.value || null)} className={inputCls}>
                <option value="">Team setting ({TEAM[teamMode]})</option>
                <option value="pin">On, with PIN</option>
                <option value="on">On, no PIN</option>
                <option value="off">Off (QR only)</option>
              </select>
            </Field>
          </div>
          <form onSubmit={pinSubmit} className="mt-3 flex flex-wrap items-end gap-2">
            <input type="hidden" name="id" value={k.id} />
            <Field label="Staff PIN" hint={`For "Check everyone out" on the kiosk.${k.has_staff_pin ? " One is set." : ""}`}>
              <input name="pin" inputMode="numeric" pattern="\d{4,8}" placeholder="4–8 digits" autoComplete="off" className={`${inputCls} max-w-[140px] font-mono`} />
            </Field>
            <button type="submit" disabled={pinPending} className={btnSmall}>Save</button>
            {k.has_staff_pin && <button type="submit" name="clear" value="1" formNoValidate disabled={pinPending} className={btnGhost}>Remove</button>}
          </form>
          {(pinState.error || pinState.message) && <p className={`mt-1 text-xs ${pinState.error ? "text-[color:var(--p-error-text)]" : muted}`}>{pinState.error ?? pinState.message}</p>}
        </>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {!k.revoked_at && <button type="button" disabled={pending} onClick={() => run(k.paused ? "resume" : "pause")} className={btnGhost}>{k.paused ? "Resume" : "Pause"}</button>}
        <button type="button" disabled={pending} onClick={() => run("repair")} className={btnGhost}>{k.revoked_at ? "Turn back on (new code)" : "New pairing code"}</button>
        {!k.revoked_at && <button type="button" disabled={pending} onClick={() => { if (window.confirm(`Turn off ${k.name}? It stops working right away.`)) run("revoke"); }} className={btnGhost}>Turn off</button>}
        {k.revoked_at && <button type="button" disabled={pending} onClick={() => { if (window.confirm(`Delete ${k.name}?`)) run("delete"); }} className={btnGhost}>Delete</button>}
      </div>
      {err && <p className="mt-2 text-sm text-[color:var(--p-error-text)]">{err}</p>}
    </article>
  );
}
