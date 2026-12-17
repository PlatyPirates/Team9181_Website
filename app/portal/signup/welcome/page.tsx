import type { Metadata } from "next";
import Link from "next/link";
import { PortalAuthShell, PortalAuthCard } from "@/components/PortalAuth";
import { TEAM_EMAIL } from "@/lib/team-contact";

export const metadata: Metadata = { title: "Account created" };

const step = "flex gap-3";
const num =
  "flex size-6 shrink-0 items-center justify-center rounded-full border border-[color:var(--p-accent)] font-mono text-xs text-[color:var(--p-accent)]";
const cta =
  "block w-full rounded border-2 border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] px-4 py-2.5 text-center font-bold text-[color:var(--p-cta-text)] no-underline hover:bg-[color:var(--p-cta-hover-bg)] hover:text-[color:var(--p-cta-text)]";

export default async function SignupWelcomePage({ searchParams }: { searchParams: Promise<{ confirm?: string; invited?: string }> }) {
  const { confirm, invited } = await searchParams;
  const needsConfirm = Boolean(confirm);
  return (
    <PortalAuthShell>
      <PortalAuthCard
        eyebrow="FRC 9181 · Member Portal"
        title="Welcome aboard!"
        subtitle="Congratulations, your PlatyPirates account has been created."
      >
        <ol className="mb-6 space-y-4 text-[color:var(--p-text)]">
          {needsConfirm ? (
            <li className={step}>
              <span className={num}>1</span>
              <span>
                <strong>Check your inbox.</strong> We sent you an email with a link to confirm your email address.
                Open it to finish setting up your account. If it isn&apos;t there in a few minutes, look in your spam or junk folder.
              </span>
            </li>
          ) : null}
          {invited ? (
            <li className={step}>
              <span className={num}>{needsConfirm ? 2 : 1}</span>
              <span>
                <strong>Sign in and open your Profile.</strong> A Lead invited you, so your account is already approved.
                Your Profile will offer to fill itself in from your interest form.
              </span>
            </li>
          ) : (
            <li className={step}>
              <span className={num}>{needsConfirm ? 2 : 1}</span>
              <span>
                <strong>Wait for approval.</strong> A team administrator reviews every new account. You can sign in
                once yours is approved.
              </span>
            </li>
          )}
        </ol>
        <Link href="/portal/login" className={cta}>Go to sign in</Link>
        <p className="mt-5 text-sm text-[color:var(--p-text-muted)]">
          Questions? Email{" "}
          <a href={`mailto:${TEAM_EMAIL}`} className="text-[color:var(--p-accent)] hover:underline">{TEAM_EMAIL}</a>.
        </p>
      </PortalAuthCard>
    </PortalAuthShell>
  );
}
