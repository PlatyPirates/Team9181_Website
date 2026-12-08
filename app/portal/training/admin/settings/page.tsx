import type { Metadata } from "next";
import { createClient } from "@/utils/supabase/server";
import { requireTrn } from "@/lib/training-server";
import SettingsForm from "./SettingsForm";
import { PageHead, panel } from "../../_components/ui";
import { TrnNav } from "../../_components/nav";

export const metadata: Metadata = { title: "Settings · Training" };

export default async function Settings() {
  const ctx = await requireTrn("/portal/training/admin/settings", "settings");
  const sb = await createClient();
  // Columns from migration 0028; until it's run the switches show as off.
  const { data: jobs } = await sb.from("trn_settings").select("badge_alerts_frequent, due_alerts_frequent").maybeSingle();
  return (
    <main className="mx-auto max-w-[900px] px-6 py-10">
      <PageHead eyebrowText="TRN · Admin" title="Settings" />
      <TrnNav active="settings" ctx={ctx} />
      <section className={`${panel} mt-6`}>
        <SettingsForm uploadMb={ctx.uploadMb} badgeFrequent={!!jobs?.badge_alerts_frequent} dueFrequent={!!jobs?.due_alerts_frequent} />
      </section>
    </main>
  );
}
