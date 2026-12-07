"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { resetQuiz } from "../../actions";

/** Give a learner fresh tries on a quiz with a try limit. */
export default function ResetQuiz({ learnerId, moduleId, blockId }: { learnerId: string; moduleId: string; blockId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <button type="button" disabled={busy}
        className="rounded border border-[color:var(--p-border-strong)] px-2 py-0.5 text-xs text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)] disabled:opacity-50"
        onClick={async () => {
          setBusy(true); setErr(null);
          const r = await resetQuiz(learnerId, moduleId, blockId);
          setBusy(false);
          if (r.error) setErr(r.error); else router.refresh();
        }}>{busy ? "Resetting…" : "Reset tries"}</button>
      {err && <span className="text-xs text-[color:var(--p-error-text)]">{err}</span>}
    </>
  );
}
