import type { Metadata } from "next";
import { requirePur, waitingCounts } from "@/lib/purchases-server";
import AllSettingsLink from "@/components/portal/AllSettingsLink";
import PurchaseSettings from "./Sections";
import PurPage from "../../_components/PurPage";

export const metadata: Metadata = { title: "Settings · Purchases" };

export default async function Settings() {
  const ctx = await requirePur("/portal/purchases/admin/settings", "settings");
  const waiting = await waitingCounts();
  return (
    <PurPage active="settings" ctx={ctx} waiting={waiting} over="BUY · Admin" title="Settings" actions={<AllSettingsLink app="purchases" />}>
      <PurchaseSettings ctx={ctx} />
    </PurPage>
  );
}
