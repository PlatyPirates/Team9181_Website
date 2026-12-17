"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { selfCheck, type ActionState } from "../actions";
import { btnCta, btnGhost, inputCls, muted } from "./ui";

/** Member's own check-in/out after scanning the event QR (or typing its code). */
export function SelfCheck({ eventId, code: c0, isIn, isOut }: { eventId: string; code: string; isIn: boolean; isOut: boolean }) {
  const [code, setCode] = useState(c0);
  const [msg, setMsg] = useState<ActionState | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const go = (action: "in" | "out") => start(async () => {
    const r = await selfCheck(eventId, code.replace(/[^a-z0-9]/gi, "").toUpperCase(), action);
    setMsg(r);
    router.refresh();
  });
  return (
    <div className="space-y-4">
      {!c0 && (
        <label className="block text-sm font-semibold">The code on the organizer&apos;s screen
          <input className={`${inputCls} mt-1 font-mono text-2xl uppercase tracking-[0.2em]`} value={code} maxLength={7} autoFocus
            onChange={(e) => setCode(e.target.value)} placeholder="ABC-123" />
        </label>
      )}
      <div className="flex flex-col gap-3 sm:flex-row">
        {!isIn || isOut ? (
          <button type="button" disabled={pending || code.length < 6} className={`${btnCta} w-full px-6 py-4 text-lg sm:w-auto`} onClick={() => go("in")}>{pending ? "…" : "Check in"}</button>
        ) : (
          <button type="button" disabled={pending || code.length < 6} className={`${btnGhost} w-full px-6 py-4 text-lg sm:w-auto`} onClick={() => go("out")}>{pending ? "…" : "Check out"}</button>
        )}
      </div>
      {msg && <p role="status" className={`text-base ${msg.error ? "text-[color:var(--p-error-text)]" : "font-semibold"}`}>{msg.error ?? msg.message}</p>}
      <p className={`text-xs ${muted}`}>Codes stay good for 10 minutes. If yours expired, scan the QR code again.</p>
    </div>
  );
}
