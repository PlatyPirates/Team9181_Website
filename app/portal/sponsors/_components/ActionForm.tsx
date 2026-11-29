"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { btnCta, errorBox, muted } from "./ui";

export type FormState = { error?: string; ok?: boolean; savedAt?: number; message?: string };

/**
 * A form wired to a server action that keeps what was typed on error, and shows
 * "Saved" or the error under the button. `resetOnSave` clears it after a success
 * (for "add another" forms).
 */
export default function ActionForm({
  action, children, submitLabel = "Save", className = "", resetOnSave, footer, disabled,
}: {
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
  children: ReactNode;
  submitLabel?: string;
  className?: string;
  resetOnSave?: boolean;
  footer?: ReactNode;
  disabled?: boolean;
}) {
  const [state, submit, pending] = useKeptActionState<FormState, FormData>(action, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok && resetOnSave) ref.current?.reset();
  }, [state.savedAt, state.ok, resetOnSave]);
  return (
    <form ref={ref} onSubmit={submit} className={className}>
      <fieldset disabled={disabled} className="contents">{children}</fieldset>
      {state.error && <p className={`${errorBox} col-span-full mt-3`} role="alert">{state.error}</p>}
      <div className="col-span-full mt-3 flex flex-wrap items-center gap-3">
        {!disabled && (
          <button type="submit" className={btnCta} disabled={pending}>
            {pending ? "Saving…" : submitLabel}
          </button>
        )}
        {state.ok && !pending && <span className={`text-sm ${muted}`} role="status">{state.message ?? "Saved"}</span>}
        {footer}
      </div>
    </form>
  );
}
