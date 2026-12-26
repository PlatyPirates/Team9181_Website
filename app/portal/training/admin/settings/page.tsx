import type { Metadata } from "next";
import { requireTrn } from "@/lib/training-server";
import AllSettingsLink from "@/components/portal/AllSettingsLink";
import TrainingSettings from "./Sections";
import { PageHead } from "../../_components/ui";
import { TrnNav } from "../../_components/nav";

export const metadata: Metadata = { title: "Settings · Training" };

export default async function Settings() {
  const ctx = await requireTrn("/portal/training/admin/settings", "settings");
  return (
    <main className="mx-auto max-w-[900px] px-6 py-10">
      <PageHead eyebrowText="TRN · Admin" title="Settings" actions={<AllSettingsLink app="training" />} />
      <TrnNav active="settings" ctx={ctx} />
      <TrainingSettings ctx={ctx} />
    </main>
  );
}
