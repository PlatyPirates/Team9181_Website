import type { Metadata } from "next";
import { createClient } from "@/utils/supabase/server";
import { getSeasons, getSettings, requireAtt } from "@/lib/attendance-server";
import { AttNav } from "../../_components/nav";
import { PageHead } from "../../_components/ui";
import { Seasons, SettingsForm } from "./Forms";

export const metadata: Metadata = { title: "Settings · Attendance / Hours" };

export default async function SettingsPage() {
  const ctx = await requireAtt("/portal/attendance/admin/settings", "settings");
  const sb = await createClient();
  const [s, seasons, { data: cats }] = await Promise.all([getSettings(sb), getSeasons(sb), sb.from("calendar_categories").select("id, name").order("name")]);
  return (
    <main className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHead eyebrowText="ATT · Admin" title="Settings" />
      <AttNav active="settings" ctx={ctx} />
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <SettingsForm s={s} categories={(cats ?? []) as { id: string; name: string }[]} />
        <div><Seasons seasons={seasons} /></div>
      </div>
    </main>
  );
}
