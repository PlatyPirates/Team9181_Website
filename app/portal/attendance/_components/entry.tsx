"use client";
// Delete button for one time entry (My hours, a person's page).
import { useState, useTransition } from "react";
import { deleteEntry } from "../actions";

export function DeleteEntry({ id, mode }: { id: string; mode: "own" | "ask" }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  if (msg && !msg.bad) return <span className="text-xs text-[color:var(--p-text-muted)]">{msg.text}</span>;
  const go = () => {
    let reason: string | null = null;
    if (mode === "own") {
      if (!window.confirm("Delete this time entry? Its hours come off your total. This can't be undone.")) return;
    } else {
      reason = window.prompt("Why should this student's entry be deleted? Another mentor or Lead has to approve it.");
      if (reason == null) return;
      if (reason.trim().length < 2) { setMsg({ text: "Add a short reason.", bad: true }); return; }
    }
    start(async () => {
      const r = await deleteEntry(id, reason);
      setMsg(r.error ? { text: r.error, bad: true } : { text: r.message ?? "Done." });
    });
  };
  return (
    <span>
      <button type="button" disabled={pending} onClick={go} className="text-[color:var(--p-error-text)] hover:underline disabled:opacity-50">
        {pending ? "…" : mode === "own" ? "Delete" : "Ask to delete"}
      </button>
      {msg?.bad && <span className="ml-2 text-[color:var(--p-error-text)]">{msg.text}</span>}
    </span>
  );
}
