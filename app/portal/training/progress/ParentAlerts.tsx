import { createClient } from "@/utils/supabase/server";
import ParentAlertsToggle from "./ParentAlertsToggle";

/** Parents: opt in to copies of their student's new assignments and badges. */
export default async function ParentAlerts({ memberId }: { memberId: string }) {
  const sb = await createClient();
  const { data } = await sb.from("notification_prefs").select("trn_parent").eq("user_id", memberId).maybeSingle();
  return <ParentAlertsToggle on={!!data?.trn_parent} />;
}
