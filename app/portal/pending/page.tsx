import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PortalAuthShell, PortalAuthCard } from "@/components/PortalAuth";
import { getMember } from "@/lib/auth";
import SignOutButton from "@/components/SignOutButton";
import { TEAM_EMAIL } from "@/lib/team-contact";

export const metadata: Metadata = { title: "Account status" };

export default async function PendingPage() {
  const m = await getMember();
  if (!m) redirect("/portal/login");
  if (m.status === "active") redirect("/portal");
  return (
    <PortalAuthShell>
      <PortalAuthCard
        eyebrow="FRC 9181"
        title={`Hi, ${m.full_name || m.username}!`}
        subtitle={
          m.status === "declined" ? (
            <>
              This account request wasn&apos;t approved. If you think that&apos;s a mistake, email{" "}
              <a href={`mailto:${TEAM_EMAIL}`} className="text-[color:var(--p-accent)] underline">{TEAM_EMAIL}</a> and
              we&apos;ll take another look.
            </>
          ) : m.status === "disabled" ? (
            <>
              This account has been deactivated. If you think that&apos;s a mistake, email{" "}
              <a href={`mailto:${TEAM_EMAIL}`} className="text-[color:var(--p-accent)] underline">{TEAM_EMAIL}</a> to appeal it
              and we&apos;ll sort it out.
            </>
          ) : (
            <>
              Your account is pending approval. An administrator is looking it over, and you&apos;ll have access as soon
              as it&apos;s approved. If it&apos;s urgent, email{" "}
              <a href={`mailto:${TEAM_EMAIL}`} className="text-[color:var(--p-accent)] underline">{TEAM_EMAIL}</a>.
            </>
          )
        }
      >
        <SignOutButton />
      </PortalAuthCard>
    </PortalAuthShell>
  );
}
