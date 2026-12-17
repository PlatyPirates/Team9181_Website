import type { Metadata } from "next";
import Link from "next/link";
import { PortalAuthShell, PortalAuthCard } from "@/components/PortalAuth";
import { loadInvite } from "@/lib/recruit-invite";
import SignupForm from "./SignupForm";

export const metadata: Metadata = { title: "Create account" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ invite?: string }> }) {
  const { invite: token } = await searchParams;
  const invite = token ? await loadInvite(token) : null;
  return (
    <PortalAuthShell>
      <PortalAuthCard
        eyebrow="FRC 9181 · Member Portal"
        title="Create your account"
        subtitle={
          invite
            ? "Thanks for filling out our interest form! Your name and email are filled in. Pick a username and password to finish."
            : token
              ? "This invite link has expired or was already used. You can still sign up below; a Lead approves new accounts."
              : "New accounts wait for a Lead to approve them before anything unlocks."
        }
      >
        <SignupForm invite={invite ? { token: token!, name: invite.name, email: invite.email, joiningAs: invite.joiningAs } : null} />
        <p className="mt-5 text-sm text-[color:var(--p-text-muted)]">
          Already have an account? <Link href="/portal/login" className="text-[color:var(--p-accent)] hover:underline">Sign in</Link>.
        </p>
      </PortalAuthCard>
    </PortalAuthShell>
  );
}
