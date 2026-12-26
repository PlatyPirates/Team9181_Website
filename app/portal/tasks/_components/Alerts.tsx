"use client";
import Link from "next/link";
import { useState } from "react";
import { ALERT_KINDS } from "@/lib/tasks";
import { errMsg, sb } from "@/lib/tasks-client";
import { box, lbl } from "./bits";
import { useTasks } from "./shell";

interface Prefs { tsk_email: boolean; tsk_push: boolean; tsk_muted: string[] }

/** Task alerts by email / phone push (notification_prefs, same row as the other apps). */
export function Alerts() {
  const { uid } = useTasks();
  const [p, setP] = useState<Prefs | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = async () => {
    if (p) return;
    const { data } = await sb().from("notification_prefs").select("tsk_email, tsk_push, tsk_muted").eq("user_id", uid).maybeSingle();
    setP((data as Prefs | null) ?? { tsk_email: true, tsk_push: true, tsk_muted: ["idea"] });
  };
  const save = async (next: Prefs) => {
    const before = p;
    setP(next); setMsg(null);
    const { error } = await sb().from("notification_prefs").upsert({ user_id: uid, ...next }, { onConflict: "user_id" });
    if (error) { setP(before); setMsg(errMsg(error)); } else setMsg("✓ Saved");
  };
  return (
    <details className={`${box} p-[18px]`} onToggle={(e) => e.currentTarget.open && load()}>
      <summary className={`cursor-pointer ${lbl}`}>My alerts</summary>
      {p && (
        <div className="mt-3 grid gap-2 text-[13px]">
          <label className="flex items-center gap-2"><input type="checkbox" checked={p.tsk_email} onChange={(e) => save({ ...p, tsk_email: e.target.checked })} /> Email</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={p.tsk_push} onChange={(e) => save({ ...p, tsk_push: e.target.checked })} /> Phone push (<Link href="/portal/settings#phone" className="underline">set up in Settings</Link>)</label>
          <p className={`mt-2 ${lbl}`}>Tell me when</p>
          {ALERT_KINDS.map((k) => (
            <label key={k.key} className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={!p.tsk_muted.includes(k.key)}
              onChange={(e) => save({ ...p, tsk_muted: e.target.checked ? p.tsk_muted.filter((x) => x !== k.key) : [...p.tsk_muted, k.key] })} /> {k.label}</label>
          ))}
          <p role="status" className="min-h-5 font-semibold">{msg}</p>
        </div>
      )}
    </details>
  );
}
