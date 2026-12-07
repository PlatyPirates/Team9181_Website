"use client";
import { useState } from "react";
import Link from "next/link";
import { setTrainingAlerts } from "./actions";

/** Training email / phone push switches (notification_prefs.trn_email / trn_push). */
export default function AlertsToggle({ email: e0, push: p0, pushReady }: { email: boolean; push: boolean; pushReady: boolean }) {
  const [email, setEmail] = useState(e0);
  const [push, setPush] = useState(p0);
  const [msg, setMsg] = useState<string | null>(null);
  const save = async (e: boolean, p: boolean) => {
    setEmail(e); setPush(p); setMsg(null);
    const r = await setTrainingAlerts(e, p);
    setMsg(r.error ?? "Saved");
  };
  return (
    <div className="mt-2 grid gap-1.5 text-sm text-[color:var(--p-text)]">
      <p className="text-[color:var(--p-text-muted)]">New assignments, due-soon and overdue reminders, sign-off results, and (for mentors) sign-off requests and reviews.</p>
      <label className="flex items-center gap-2"><input type="checkbox" checked={email} onChange={(ev) => save(ev.target.checked, push)} /> Email</label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={push && pushReady} disabled={!pushReady} onChange={(ev) => save(email, ev.target.checked)} /> Phone push
        {!pushReady && <span className="text-xs text-[color:var(--p-text-muted)]">(set up phone alerts in <Link href="/portal/profile" className="underline">Profile → Notifications</Link> first)</span>}
      </label>
      {msg && <span className="text-xs text-[color:var(--p-text-muted)]" role="status">{msg}</span>}
    </div>
  );
}
