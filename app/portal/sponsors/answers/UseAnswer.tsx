"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { reuseAnswer } from "../actions";
import { btnSmall } from "../_components/ui";

export default function UseAnswer({ itemId, sourceId }: { itemId: string; sourceId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState("");
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" className={btnSmall} disabled={pending}
        onClick={() => start(async () => {
          const r = await reuseAnswer(itemId, sourceId);
          if (r.error) setErr(r.error);
          else router.push(`/portal/sponsors/items/${itemId}?tab=work`);
        })}>
        {pending ? "Copying…" : "Use this"}
      </button>
      {err && <span className="text-xs text-[color:var(--p-error-text)]">{err}</span>}
    </span>
  );
}
