"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { signOffNow } from "../../actions";

/** Sign off a hands-on task on the spot (the learner showed you in person). */
export default function SignNow({ learnerId, moduleId, blockId, pending }: { learnerId: string; moduleId: string; blockId: string; pending: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const btn = "rounded border border-[#2f6b3a] px-2 py-0.5 text-xs font-semibold text-[#2f6b3a] hover:bg-[#2f6b3a] hover:text-white disabled:opacity-50 [[data-portal-theme=dark]_&]:text-[#7fc78d]";
  if (!open) return <button type="button" className={btn} onClick={() => setOpen(true)}>{pending ? "Sign off…" : "Sign off in person…"}</button>;
  return (
    <span className="flex flex-wrap items-center gap-1">
      <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Note (optional)" aria-label="Note"
        className="rounded border border-[color:var(--p-border)] bg-[color:var(--p-input-bg)] px-2 py-0.5 text-xs text-[color:var(--p-text)]" />
      <button type="button" className={btn} disabled={busy} onClick={async () => {
        setBusy(true); setErr(null);
        const r = await signOffNow(learnerId, moduleId, blockId, note);
        setBusy(false);
        if (r.error) setErr(r.error); else router.refresh();
      }}>{busy ? "Saving…" : "Confirm ✓"}</button>
      <button type="button" className="text-xs text-[color:var(--p-text-muted)] underline" onClick={() => setOpen(false)}>Cancel</button>
      {err && <span className="text-xs text-[color:var(--p-error-text)]">{err}</span>}
    </span>
  );
}
