import { createClient } from "@/utils/supabase/server";
import type { TrnContext } from "@/lib/training-server";
import SettingsForm from "./SettingsForm";
import { panel } from "../../_components/ui";

/** The settings themselves, shown on this app's Settings page and in the Settings app. The caller checks who may open it. */
export default async function TrainingSettings({ ctx }: { ctx: TrnContext }) {
  const sb = await createClient();
  // Columns from migration 0028; until it's run the switches show as off.
  const { data: jobs } = await sb.from("trn_settings").select("badge_alerts_frequent, due_alerts_frequent").maybeSingle();
  return (
    <section className={`${panel} mt-6`}>
      <SettingsForm uploadMb={ctx.uploadMb} badgeFrequent={!!jobs?.badge_alerts_frequent} dueFrequent={!!jobs?.due_alerts_frequent} />
    </section>
  );
}
