"use client";
import Link from "next/link";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { USERNAME_PATTERN } from "@/lib/username";
import {
  createAccountFromInquiry,
  linkInquiryAccount,
  prefillFromInquiry,
  sendInquiryInvite,
  type RecruitState,
} from "./account-actions";

const initial: RecruitState = {};
const btn =
  "rounded border border-[color:var(--p-border-strong)] px-2 py-1 text-xs text-[color:var(--p-accent)] hover:bg-[color:var(--p-cta-bg)] hover:text-[color:var(--p-cta-text)] disabled:opacity-60";
const cta =
  "rounded border-2 border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] px-3 py-1.5 text-sm font-bold text-[color:var(--p-cta-text)] hover:bg-[color:var(--p-cta-hover-bg)] disabled:opacity-60";
const input =
  "w-full rounded border border-[color:var(--p-border)] bg-[color:var(--p-input-bg)] px-2 py-1 text-sm text-[color:var(--p-text)]";
const label = "mb-0.5 block font-mono text-[0.62rem] uppercase tracking-[0.14em] text-[color:var(--p-text-muted)]";
const summary = "cursor-pointer font-mono text-xs uppercase tracking-[0.14em] text-[color:var(--p-accent)]";

function Note({ s }: { s: RecruitState }) {
  if (s.error)
    return (
      <p className="mt-2 rounded border border-[color:var(--p-error-border)] bg-[color:var(--p-error-bg)] px-2 py-1 text-xs text-[color:var(--p-error-text)]">
        {s.error}
      </p>
    );
  if (s.ok)
    return (
      <p className="mt-2 rounded border border-[color:var(--p-hint-border)] bg-[color:var(--p-hint-bg)] px-2 py-1 text-xs text-[color:var(--p-text)]">
        {s.ok}
      </p>
    );
  return null;
}

/** Suggest a username from a name: "Jane Q. Doe" → "jane.doe". */
function suggestUsername(name: string, email: string) {
  const words = name.toLowerCase().normalize("NFD").replace(/[^a-z\s]/g, "").split(/\s+/).filter(Boolean);
  const base = words.length >= 2 ? `${words[0]}.${words[words.length - 1]}` : words[0] || email.split("@")[0] || "";
  return base.replace(/[^a-z0-9._-]/g, "").slice(0, 32);
}

export interface RecruitAccountProps {
  id: string;
  name: string;
  email: string;
  role: "student" | "mentor";
  account: { username: string; full_name: string | null; status: string } | null;
  prefillState: "used" | "dismissed" | null;
  invitedAt: string | null;
}

export default function RecruitAccount(p: RecruitAccountProps) {
  const [createState, createAction, creating] = useKeptActionState(createAccountFromInquiry, initial);
  const [inviteState, inviteAction, inviting] = useKeptActionState(sendInquiryInvite, initial);
  const [fillState, fillAction, filling] = useKeptActionState(prefillFromInquiry, initial);
  const [linkState, linkAction, linking] = useKeptActionState(linkInquiryAccount, initial);

  if (p.account) {
    return (
      <div className="mt-4 rounded-lg border border-[color:var(--p-border)] bg-[color:var(--p-hint-bg)] p-3 text-sm text-[color:var(--p-text)]">
        <div>
          Portal account:{" "}
          <Link href={`/portal/roster/${p.account.username}`} className="font-semibold text-[color:var(--p-accent)] underline">
            {p.account.full_name || p.account.username}
          </Link>{" "}
          <span className="font-mono text-xs text-[color:var(--p-text-muted)]">@{p.account.username}</span>
          {p.account.status === "pending" ? <span className="ml-2 text-xs text-[color:var(--p-text-muted)]">(waiting for approval)</span> : null}
        </div>
        <div className="mt-1 text-xs text-[color:var(--p-text-muted)]">
          {p.prefillState === "used"
            ? "Profile was filled in from this form."
            : p.prefillState === "dismissed"
              ? "They chose not to use this form on their profile."
              : "They'll be asked on their Profile whether to fill it in from this form."}
        </div>
        {p.prefillState !== "used" ? (
          <form onSubmit={fillAction} className="mt-2">
            <input type="hidden" name="id" value={p.id} />
            <button className={btn} disabled={filling}>{filling ? "Filling in…" : "Fill their profile from this form now"}</button>
            <Note s={fillState} />
          </form>
        ) : null}
      </div>
    );
  }

  const invited = p.invitedAt
    ? new Date(p.invitedAt).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" })
    : null;

  return (
    <div className="mt-4 rounded-lg border border-dashed border-[color:var(--p-border-strong)] p-3">
      <div className="text-sm font-semibold text-[color:var(--p-text)]">No portal account yet</div>
      <p className="mt-0.5 text-xs text-[color:var(--p-text-muted)]">
        Make the account for them with their profile filled in, or email an invite so they sign up themselves and their Profile offers to fill in from this form.
      </p>

      <form onSubmit={inviteAction} className="mt-3 flex flex-wrap items-center gap-2">
        <input type="hidden" name="id" value={p.id} />
        <button className={cta} disabled={inviting || !p.email}>
          {inviting ? "Sending…" : invited ? "Send the invite again" : "Email them an invite"}
        </button>
        {invited ? <span className="text-xs text-[color:var(--p-text-muted)]">Invite sent {invited}</span> : null}
      </form>
      <Note s={inviteState} />

      <details className="mt-3">
        <summary className={summary}>Create the account for them</summary>
        <form onSubmit={createAction} className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input type="hidden" name="id" value={p.id} />
          <label className="block">
            <span className={label}>Full name</span>
            <input name="full_name" defaultValue={p.name} required maxLength={120} className={input} />
          </label>
          <label className="block">
            <span className={label}>Username</span>
            <input name="username" defaultValue={suggestUsername(p.name, p.email)} required pattern={USERNAME_PATTERN} className={input} />
          </label>
          <label className="block sm:col-span-2">
            <span className={label}>Email (they sign in with this)</span>
            <input name="email" type="email" defaultValue={p.email} required className={input} />
          </label>
          <label className="flex items-center gap-2 text-xs text-[color:var(--p-text)] sm:col-span-2">
            <input type="checkbox" name="prefill" defaultChecked /> Fill in their profile from this form
          </label>
          <p className="text-xs text-[color:var(--p-text-muted)] sm:col-span-2">
            The account is a {p.role} account and is approved right away. They get a welcome email with a link to choose their password.
          </p>
          <div className="sm:col-span-2">
            <button className={cta} disabled={creating}>{creating ? "Creating…" : `Create ${p.role} account`}</button>
          </div>
        </form>
        <Note s={createState} />
      </details>

      <details className="mt-2">
        <summary className={summary}>They already have an account</summary>
        <form onSubmit={linkAction} className="mt-2 flex flex-wrap items-end gap-2">
          <input type="hidden" name="id" value={p.id} />
          <label className="block">
            <span className={label}>Their username</span>
            <input name="username" required className={input} />
          </label>
          <button className={btn} disabled={linking}>{linking ? "Linking…" : "Link"}</button>
        </form>
        <Note s={linkState} />
      </details>
    </div>
  );
}
