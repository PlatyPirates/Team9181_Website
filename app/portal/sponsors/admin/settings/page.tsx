import type { Metadata } from "next";
import { requireFunding, pendingCounts } from "@/lib/funding-server";
import AllSettingsLink from "@/components/portal/AllSettingsLink";
import SponsorSettings from "./Sections";
import { PageHead, SponsorsNav } from "../../_components/ui";

export const metadata: Metadata = { title: "Settings · Grants & Sponsors" };

export default async function SettingsPage() {
  const ctx = await requireFunding("/portal/sponsors/admin/settings", "settings");
  const counts = await pendingCounts(ctx);
  return (
    <main className="mx-auto max-w-[1100px] px-6 py-10">
      <PageHead eyebrowText="GRN · Admin" title="Settings" actions={<AllSettingsLink app="sponsors" />} />
      <SponsorsNav active="settings" can={ctx.can} pending={counts.suggestions + counts.requests + counts.listings} />
      <SponsorSettings ctx={ctx} />
    </main>
  );
}
