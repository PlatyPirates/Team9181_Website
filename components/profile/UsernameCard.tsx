"use client";
import { useEffect, useState } from "react";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { changeUsername, checkUsername, withdrawUsernameRequest, type UsernameState } from "@/app/portal/profile/username-actions";
import { USERNAME_HINT, USERNAME_PATTERN } from "@/lib/username";
import { btnCta, errorBox, hintBox, inputCls, labelCls, muted } from "./styles";

/** Profile → Change username. Students' changes wait for a parent or Lead. */
export default function UsernameCard({
  username,
  isStudent,
  pending,
}: {
  username: string;
  isStudent: boolean;
  pending: { id: string; new_username: string } | null;
}) {
  const [state, action, saving] = useKeptActionState<UsernameState, FormData>(changeUsername, {});
  const [check, setCheck] = useState<{ ok: boolean; message: string } | null>(null);
  const [value, setValue] = useState("");

  // Ask the database whether the name is free, a moment after typing stops.
  useEffect(() => {
    const v = value.trim();
    if (!v) return;
    let live = true;
    const t = setTimeout(async () => {
      const r = await checkUsername(v);
      if (live) setCheck(r);
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [value]);

  // Clear the box after a successful change or request.
  const [seen, setSeen] = useState(state.savedAt);
  if (state.savedAt !== seen) {
    setSeen(state.savedAt);
    if (state.ok) {
      setValue("");
      setCheck(null);
    }
  }

  return (
    <div className="space-y-4 text-[color:var(--p-text)]">
      <p>
        Your username is <strong>@{username}</strong>. You can sign in with it or with your email.
        {isStudent ? " A parent or Lead has to approve a new one before it takes effect." : ""}
      </p>
      {pending ? (
        <div className={`${hintBox} flex flex-wrap items-center justify-between gap-3`}>
          <span>
            Waiting for a parent or Lead to approve <strong>@{pending.new_username}</strong>.
          </span>
          <form action={withdrawUsernameRequest}>
            <input type="hidden" name="id" value={pending.id} />
            <button className="text-xs text-[color:var(--p-text-faint)] underline hover:text-[color:var(--p-error-text)]">Cancel request</button>
          </form>
        </div>
      ) : (
        <form onSubmit={action} className="space-y-2">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className="block flex-1">
              <span className={labelCls}>New username</span>
              <input
                name="new_username"
                required
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                pattern={USERNAME_PATTERN}
                title={USERNAME_HINT}
                maxLength={32}
                value={value}
                onChange={(e) => {
                  setValue(e.target.value);
                  if (!e.target.value.trim()) setCheck(null);
                }}
                className={inputCls}
              />
            </label>
            <button type="submit" disabled={saving || check?.ok === false} className={btnCta}>
              {saving ? "Saving…" : isStudent ? "Ask for approval" : "Change username"}
            </button>
          </div>
          {check?.message && value.trim() ? (
            <p
              aria-live="polite"
              className={`text-sm font-semibold ${check.ok ? "text-[#15803d]" : "text-[color:var(--p-error-text)]"}`}
            >
              {check.ok ? "✓ " : "✗ "}
              {check.message}
            </p>
          ) : (
            <p className={`text-xs ${muted}`}>{USERNAME_HINT}</p>
          )}
        </form>
      )}
      {state.error ? <p role="alert" className={errorBox}>{state.error}</p> : null}
      {state.ok ? <p role="status" className={hintBox}>{state.ok}</p> : null}
    </div>
  );
}
