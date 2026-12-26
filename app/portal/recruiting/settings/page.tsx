import type { Metadata } from "next";
import Link from "next/link";
import { requireLead } from "@/lib/auth";
import AllSettingsLink from "@/components/portal/AllSettingsLink";
import RecruitingSettings from "./Sections";

export const metadata: Metadata = { title: "Recruiting settings" };

export default async function RecruitingSettingsPage() {
  await requireLead("/portal/recruiting/settings");
  return (
    <main className="mx-auto max-w-[1000px] px-6 py-10">
      <Link href="/portal/recruiting" className="font-mono text-xs uppercase tracking-[0.14em] text-[color:var(--p-accent)]">
        ← Recruiting
      </Link>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-4xl font-extrabold text-[color:var(--p-text)]">Recruiting settings</h1>
        <AllSettingsLink app="recruiting" />
      </div>
      <RecruitingSettings />
    </main>
  );
}
