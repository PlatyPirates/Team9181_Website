import type { Metadata } from "next";
import { requirePur, waitingCounts } from "@/lib/purchases-server";
import AllSettingsLink from "@/components/portal/AllSettingsLink";
import PurchaseSettings from "./Sections";
import { PageHead, PurNav } from "../../_components/ui";

export const metadata: Metadata = { title: "Settings · Purchases" };

export default async function Settings() {
  const ctx = await requirePur("/portal/purchases/admin/settings", "settings");
  const waiting = await waitingCounts();
  return (
    <main className="mx-auto max-w-[1600px] px-6 py-10">
      <PageHead eyebrowText="BUY · Admin" title="Settings" actions={<AllSettingsLink app="purchases" />} />
      <PurNav active="settings" can={ctx.can} waiting={waiting} />
      <PurchaseSettings ctx={ctx} />
    </main>
  );
}
