import type { Metadata } from "next";
import Link from "next/link";
import { PortalAuthShell, PortalAuthCard } from "@/components/PortalAuth";
import { TEAM_EMAIL } from "@/lib/team-contact";

export const metadata: Metadata = { title: "Email confirmed" };

const cta =
  "block w-full rounded border-2 border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] px-4 py-2.5 text-center font-bold text-[color:var(--p-cta-text)] no-underline hover:bg-[color:var(--p-cta-hover-bg)] hover:text-[color:var(--p-cta-text)]";
const box = "mb-6 rounded border border-[color:var(--p-hint-border)] bg-[color:var(--p-hint-bg)] px-4 py-3 text-[color:var(--p-text)]";
const mail = <a href={`mailto:${TEAM_EMAIL}`} className="text-[color:var(--p-accent)] underline">{TEAM_EMAIL}</a>;

/** Shown after someone clicks "Confirm my email". `status` is their account status when known. */
export default async function EmailConfirmedPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  const active = status === "active";
  return (
    <PortalAuthShell>
      <PortalAuthCard
        eyebrow="FRC 9181 · Member Portal"
        title="Email confirmed!"
        subtitle="Thanks for confirming. Your account is all set up, so there's no need to sign up again."
      >
        {active ? (
          <p className={box}>
            <strong>You&apos;re ready to go.</strong> Your account is already approved, so you can sign in now.
          </p>
        ) : status === "disabled" || status === "declined" ? (
          <p className={box}>
            <strong>This account doesn&apos;t have access right now.</strong> If you think that&apos;s a mistake, email {mail}.
          </p>
        ) : (
          <p className={box}>
            <strong>Next: waiting for approval.</strong> A team administrator reviews every new account. You&apos;ll have
            access as soon as yours is approved. If it&apos;s urgent, email {mail}.
          </p>
        )}
        <Link href="/portal/login" className={cta}>{active ? "Sign in" : "Go to sign in"}</Link>
        {!active ? (
          <p className="mt-4 text-sm text-[color:var(--p-text-muted)]">
            You can try signing in any time. It will tell you if your account is still waiting.
          </p>
        ) : null}
      </PortalAuthCard>
    </PortalAuthShell>
  );
}
