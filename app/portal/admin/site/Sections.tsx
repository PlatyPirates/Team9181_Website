import { createClient } from "@/utils/supabase/server";
import CronSchedule, { type CronScheduleRow } from "../../calendar/settings/CronSchedule";
import CpuBudget from "../../calendar/settings/CpuBudget";
import PublicCache from "../../calendar/settings/PublicCache";
import CalendarViewOnly from "../../calendar/settings/CalendarViewOnly";

/** Everything that controls how much server time the website uses. Shown in Admin and in the Settings app, to Leads. */
export default async function SiteSettings() {
  const sb = await createClient();
  const { data } = await sb.from("cron_schedule").select("every_minutes, start_hour, end_hour, last_call_at, last_manual_at").maybeSingle();
  return (
    <div className="grid grid-cols-1 gap-6">
      <CpuBudget />
      <CronSchedule row={(data as CronScheduleRow | null) ?? null} />
      <PublicCache />
      <CalendarViewOnly />
    </div>
  );
}
