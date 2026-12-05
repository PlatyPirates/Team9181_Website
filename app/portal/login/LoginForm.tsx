"use client";
import PasswordInput from "@/components/PasswordInput";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { TEAM_EMAIL } from "@/lib/team-contact";
import { loginAction, type LoginState } from "./actions";

const initial: LoginState = {};
const label = "mb-1 block font-mono text-[0.72rem] uppercase tracking-[0.14em] text-[color:var(--p-text-muted)]";
const input =
  "w-full rounded border border-[color:var(--p-border)] bg-[color:var(--p-input-bg)] px-3 py-2 text-[color:var(--p-text)] outline-none focus:border-[color:var(--p-accent-strong)]";
const cta =
  "w-full rounded border-2 border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] px-4 py-2.5 font-bold text-[color:var(--p-cta-text)] hover:bg-[color:var(--p-cta-hover-bg)] disabled:opacity-60";
const err =
  "rounded border border-[color:var(--p-error-border)] bg-[color:var(--p-error-bg)] px-3 py-2 text-sm text-[color:var(--p-error-text)]";
const hint =
  "rounded border border-[color:var(--p-hint-border)] bg-[color:var(--p-hint-bg)] px-3 py-2 text-sm text-[color:var(--p-text)]";
const link = "font-semibold text-[color:var(--p-accent)] underline";

const Mail = () => <a href={`mailto:${TEAM_EMAIL}`} className={link}>{TEAM_EMAIL}</a>;

export default function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useKeptActionState(loginAction, initial);
  return (
    <form onSubmit={action} className="space-y-4">
      <input type="hidden" name="next" value={next} />
      <label className="block">
        <span className={label}>Username or email</span>
        <input name="identifier" type="text" autoComplete="username" required className={input} />
      </label>
      <label className="block">
        <span className={label}>Password</span>
        <PasswordInput name="password" autoComplete="current-password" required minLength={8} className={input} />
      </label>
      {state.notice === "pending" ? (
        <div role="status" className={hint}>
          <strong className="block">Your account is pending approval.</strong>
          An administrator is looking it over, and you&apos;ll be able to sign in once it&apos;s approved. If it&apos;s
          urgent, email <Mail />.
        </div>
      ) : null}
      {state.notice === "disabled" ? (
        <div role="alert" className={err}>
          <strong className="block">This account has been deactivated.</strong>
          If you think that&apos;s a mistake, email <Mail /> to appeal it and we&apos;ll sort it out.
        </div>
      ) : null}
      {state.notice === "declined" ? (
        <div role="alert" className={err}>
          <strong className="block">This account request wasn&apos;t approved.</strong>
          If you think that&apos;s a mistake, email <Mail /> and we&apos;ll take another look.
        </div>
      ) : null}
      {state.notice === "unconfirmed" ? (
        <div role="status" className={hint}>
          <strong className="block">Confirm your email first.</strong>
          We sent a confirmation link to the email you signed up with. Open it, then sign in here. Can&apos;t find it?
          Check your spam folder, or{" "}
          <button type="submit" name="intent" value="resend" formNoValidate disabled={pending} className={`${link} cursor-pointer bg-transparent p-0`}>
            send a new link
          </button>
          .
        </div>
      ) : null}
      {state.notice === "resent" ? (
        <p role="status" className={hint}>We sent a new confirmation link. Check your inbox (and spam folder).</p>
      ) : null}
      {state.error ? <p role="alert" className={err}>{state.error}</p> : null}
      <button type="submit" disabled={pending} className={cta}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
