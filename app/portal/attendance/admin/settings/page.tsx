import type { Metadata } from "next";
import { requireAtt } from "@/lib/attendance-server";
import AllSettingsLink from "@/components/portal/AllSettingsLink";
import { AttPage } from "../../_components/nav";
import AttendanceSettings from "./Sections";

export const metadata: Metadata = { title: "Settings · Attendance / Hours" };

export default async function SettingsPage() {
  const ctx = await requireAtt("/portal/attendance/admin/settings", "settings");
  return (
    <AttPage active="settings" ctx={ctx} title="Settings" actions={<AllSettingsLink app="attendance" />}>
      {/* The sections bring their own top margin, for the Settings app. */}
      <div className="-mt-2 max-w-[1200px]"><AttendanceSettings /></div>
    </AttPage>
  );
}
