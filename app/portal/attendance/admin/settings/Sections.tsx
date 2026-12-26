import { createClient } from "@/utils/supabase/server";
import { getSeasons, getSettings } from "@/lib/attendance-server";
import { Seasons, SettingsForm } from "./Forms";

/** The settings themselves, shown on this app's Settings page and in the Settings app. The caller checks who may open it. */
export default async function AttendanceSettings() {
  const sb = await createClient();
  const [s, seasons, { data: cats }] = await Promise.all([getSettings(sb), getSeasons(sb), sb.from("calendar_categories").select("id, name").order("name")]);
  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <SettingsForm s={s} categories={(cats ?? []) as { id: string; name: string }[]} />
      <div><Seasons seasons={seasons} /></div>
    </div>
  );
}
