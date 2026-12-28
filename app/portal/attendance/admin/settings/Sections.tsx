import { createClient } from "@/utils/supabase/server";
import { getBoards, getSeasons, getSettings } from "@/lib/attendance-server";
import { todayYmd } from "@/lib/attendance";
import { SettingsForm } from "./Forms";
import Leaderboards from "./Leaderboards";

/** The settings themselves, shown on this app's Settings page and in the Settings app. The caller checks who may open it. */
export default async function AttendanceSettings() {
  const sb = await createClient();
  const [s, seasons, boards, { data: cats }] = await Promise.all([getSettings(sb), getSeasons(sb), getBoards(sb), sb.from("calendar_categories").select("id, name").order("name")]);
  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <SettingsForm s={s} categories={(cats ?? []) as { id: string; name: string }[]} />
      <div><Leaderboards seasons={seasons} boards={boards} homeSeason={s.home_season} today={todayYmd()} /></div>
    </div>
  );
}
