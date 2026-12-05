"use client";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { changeEmail, type EmailChangeState } from "@/app/portal/profile/email-actions";
import { btnCta, card, errorBox, hintBox, inputCls, labelCls, muted } from "./styles";

/** Profile → Sign-in email: the address used to sign in and for portal emails. */
export default function SignInEmailCard({ email, pendingEmail, notice }: { email: string; pendingEmail: string | null; notice: string | null }) {
  const [state, action, pending] = useKeptActionState<EmailChangeState, FormData>(changeEmail, {});
  return (
    <div className={`${card} max-w-2xl space-y-4 p-6 text-[color:var(--p-text)]`}>
      <p>
        You sign in with <strong>{email}</strong>, and portal emails go there too. You can also sign in with your username.
      </p>
      {notice === "confirmed" ? (
        <p role="status" className={hintBox}>
          Link accepted. If you were also sent a link at your other address, click that one too. Your sign-in email
          changes once every link is confirmed.
        </p>
      ) : null}
      {notice === "expired" ? (
        <p role="alert" className={errorBox}>That confirmation link has expired or was already used. Ask for a new one below.</p>
      ) : null}
      {pendingEmail && !state.ok ? (
        <p role="status" className={hintBox}>
          Waiting for you to confirm <strong>{pendingEmail}</strong>. Check that inbox (and your current one) for the link.
        </p>
      ) : null}
      <form onSubmit={action} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="block flex-1">
          <span className={labelCls}>New email</span>
          <input name="new_email" type="email" required autoComplete="email" className={inputCls} pattern="[^\s@]+@[^\s@]+\.[^\s@]+" />
        </label>
        <button type="submit" disabled={pending} className={btnCta}>{pending ? "Sending…" : "Change email"}</button>
      </form>
      {state.error ? <p role="alert" className={errorBox}>{state.error}</p> : null}
      {state.ok ? <p role="status" className={hintBox}>{state.ok}</p> : null}
      <p className={`text-sm ${muted}`}>We&apos;ll send a confirmation link first. Nothing changes until you click it.</p>
    </div>
  );
}
