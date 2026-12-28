import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireMember } from "@/lib/auth";
import { loadCalendarGrid } from "@/lib/settings-perms-server";
import { getCalendarContext } from "@/lib/calendar/server";
import CalendarPage from "../../CalendarPage";
import PermissionGrid from "./PermissionGrid";

export const metadata: Metadata = { title: "Calendar permissions" };

export default async function PermissionsPage() {
  const member = await requireMember("/portal/calendar/admin/permissions");
  const ctx = await getCalendarContext(member);
  if (!ctx.perms.includes("manage_permissions")) redirect("/portal/calendar");
  const { members, catalog } = await loadCalendarGrid();

  return (
    <CalendarPage active="permissions" perms={ctx.perms} over="CALENDAR ADMIN" title="Calendar permissions" width="max-w-[1400px] px-6"
      sub={<p>
        Each box is one person&apos;s access, separate from their role. New members start with their role&apos;s defaults when a Lead approves them
        (plus the parent boxes once they&apos;re linked to a student); after that, change anyone here. Boxes save as you click.
      </p>}>
      <PermissionGrid members={members} catalog={catalog} myId={member.id} />
    </CalendarPage>
  );
}
