"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { decideRequest } from "../actions";
import { btnCta, btnSmall, inputBase } from "@/app/portal/sponsors/_components/ui";

export default function Decide({ id, own }: { id: string; own: boolean }) {
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  if (own) return <span className="text-xs text-[color:var(--p-text-muted)]">Your own request: someone else approves it.</span>;
  const go = (approve: boolean) => start(async () => {
    const r = await decideRequest(id, approve, note);
    if (r.error) setMsg(r.error); else router.refresh();
  });
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className={`${inputBase} w-48`} aria-label="Note" />
      <button type="button" className={btnCta} disabled={pending} onClick={() => go(true)}>Approve</button>
      <button type="button" className={btnSmall} disabled={pending} onClick={() => go(false)}>Decline</button>
      {msg && <span className="text-xs text-[color:var(--p-error-text)]" role="alert">{msg}</span>}
    </div>
  );
}
