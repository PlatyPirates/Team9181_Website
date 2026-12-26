import type { Metadata } from "next";
import { requireAtt } from "@/lib/attendance-server";
import AllSettingsLink from "@/components/portal/AllSettingsLink";
import { AttNav } from "../../_components/nav";
import { PageHead } from "../../_components/ui";
import AttendanceSettings from "./Sections";

export const metadata: Metadata = { title: "Settings · Attendance / Hours" };

export default async function SettingsPage() {
  const ctx = await requireAtt("/portal/attendance/admin/settings", "settings");
  return (
    <main className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHead eyebrowText="ATT · Admin" title="Settings" actions={<AllSettingsLink app="attendance" />} />
      <AttNav active="settings" ctx={ctx} />
      <AttendanceSettings />
    </main>
  );
}
