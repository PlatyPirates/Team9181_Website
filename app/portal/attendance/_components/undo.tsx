"use client";
// Under the check-in buttons, on the scan page and the Attendance home: Undo for a wrong check-in or
// check-out (10 minutes), and a way in for someone who was at a meeting but forgot to check in.
import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "@/utils/supabase/client";

interface Info { undo: "in" | "out" | null; missed: { event_id: string; occ: string; title: string } | null }
/** What's running after an undo (null: nothing). */
export type Running = { id: string; started_at: string; online: boolean; kind: "meeting" | "tracked" } | null;

export const undoneText = (what: "in" | "out", now: Running) =>
  `Check-${what} undone.${now?.kind === "tracked" ? " Your tracked hours are still running." : now ? " You're still checked in." : ""}`;

const box = "rounded-lg border-2 border-[color:var(--p-border-strong)] px-4 py-2 text-sm font-bold text-[color:var(--p-text)]";

/** seen: change it after every check-in or check-out, so this asks the database again. */
export function UndoCheck({ seen, onUndone }: { seen: string; onUndone: (what: "in" | "out", now: Running) => void }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    (async () => {
      const { data } = await createClient().rpc("att_scan_info");
      if (!gone) setInfo(data as Info | null);
    })();
    return () => { gone = true; };
  }, [seen, round]);

  const undo = async (what: "in" | "out") => {
    setBusy(true);
    const { data, error } = await createClient().rpc("att_undo", { p_what: what });
    setBusy(false);
    setErr(error?.message ?? null);
    setRound((n) => n + 1);
    if (!error) onUndone(what, (data as { session: Running }).session);
  };

  if (!info?.undo && !info?.missed && !err) return null;
  return (
    <div className="grid w-full gap-3 text-center">
      {info?.undo && (
        <button type="button" disabled={busy} onClick={() => undo(info.undo!)} className={`${box} disabled:opacity-50`}>
          Oops, undo my check-{info.undo}
        </button>
      )}
      {info?.missed && (
        <div className="rounded-lg border border-[color:var(--p-border)] bg-[color:var(--p-hint-bg)] p-3 text-sm text-[color:var(--p-text)]">
          <p>Already at {info.missed.title} and forgot to check in? Ask for your time and a mentor or Lead approves it.</p>
          <Link href={`/portal/attendance/fix?kind=missing&event=${info.missed.event_id}&occ=${encodeURIComponent(info.missed.occ)}`} prefetch={false}
            className={`${box} mt-2 inline-block no-underline`}>I forgot to check in</Link>
        </div>
      )}
      {err && <p role="alert" className="text-sm text-[color:var(--p-error-text)]">{err}</p>}
    </div>
  );
}
