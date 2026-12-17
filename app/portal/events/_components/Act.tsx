"use client";
import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";

type Result = { ok?: boolean; error?: string; message?: string };

/**
 * A button that runs one server action (bind its arguments on the server side),
 * shows what came back right under it, and refreshes the page.
 */
export function Act({ action, children, className, confirm, quiet, title }: {
  action: () => Promise<Result>; children: ReactNode; className?: string; confirm?: string; quiet?: boolean; title?: string;
}) {
  const [msg, setMsg] = useState<Result | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <span className="inline-flex flex-col items-start">
      <button type="button" disabled={pending} title={title} className={className}
        onClick={() => {
          if (confirm && !window.confirm(confirm)) return;
          start(async () => {
            const r = await action();
            setMsg(r.error || !quiet ? r : null);
            router.refresh();
          });
        }}>
        {pending ? "…" : children}
      </button>
      {msg && (msg.error || msg.message) && (
        <span role="status" className={`mt-1 max-w-xs text-xs ${msg.error ? "text-[color:var(--p-error-text)]" : "text-[color:var(--p-text-muted)]"}`}>
          {msg.error ?? msg.message}
        </span>
      )}
    </span>
  );
}
