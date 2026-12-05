import type { Metadata } from "next";
import { PortalAuthShell, PortalAuthCard } from "@/components/PortalAuth";
import ForgotForm from "./ForgotForm";

export const metadata: Metadata = { title: "Reset password" };

export default async function ForgotPage({ searchParams }: { searchParams: Promise<{ expired?: string }> }) {
  const { expired } = await searchParams;
  return (
    <PortalAuthShell>
      <PortalAuthCard eyebrow="FRC 9181" title="Reset password" subtitle="We'll email you a link to pick a new one.">
        {expired ? (
          <p role="alert" className="mb-4 rounded border border-[color:var(--p-error-border)] bg-[color:var(--p-error-bg)] px-3 py-2 text-sm text-[color:var(--p-error-text)]">
            That reset link has expired or was already used. Ask for a new one below.
          </p>
        ) : null}
        <ForgotForm />
      </PortalAuthCard>
    </PortalAuthShell>
  );
}
