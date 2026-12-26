import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireMember } from "@/lib/auth";
import { loadCalendarGrid } from "@/lib/settings-perms-server";
import { getCalendarContext } from "@/lib/calendar/server";
import CalendarNav from "../../CalendarNav";
import PermissionGrid from "./PermissionGrid";
import { eyebrow, h1, muted } from "../../styles";

export const metadata: Metadata = { title: "Calendar permissions" };

export default async function PermissionsPage() {
  const member = await requireMember("/portal/calendar/admin/permissions");
  const ctx = await getCalendarContext(member);
  if (!ctx.perms.includes("manage_permissions")) redirect("/portal/calendar");
  const { members, catalog } = await loadCalendarGrid();

  return (
    <main className="mx-auto max-w-[1400px] px-6 py-10">
      <span className={eyebrow}>CALENDAR ADMIN</span>
      <h1 className={h1}>Calendar permissions</h1>
      <p className={`mt-3 max-w-3xl ${muted}`}>
        Each box is one person&apos;s access, separate from their role. New members start with their role&apos;s defaults when a Lead approves them
        (plus the parent boxes once they&apos;re linked to a student); after that, change anyone here. Boxes save as you click.
      </p>
      <CalendarNav active="permissions" perms={ctx.perms} />
      <PermissionGrid members={members} catalog={catalog} myId={member.id} />
    </main>
  );
}
