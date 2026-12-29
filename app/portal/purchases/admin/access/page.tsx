import type { Metadata } from "next";
import { requirePur, waitingCounts } from "@/lib/purchases-server";
import { loadStudentAccess } from "@/lib/app-access";
import StudentAccessList from "@/components/portal/StudentAccessList";
import { setStudentAccess } from "../actions";
import { muted, sectionTitle } from "../../_components/ui";
import PurPage from "../../_components/PurPage";

export const metadata: Metadata = { title: "Student access · Purchases" };

export default async function PurStudentAccessPage() {
  const ctx = await requirePur("/portal/purchases/admin/access", ["grant_access", "manage_permissions"]);
  const [{ rows, roleDefaults }, waiting] = await Promise.all([loadStudentAccess("pur"), waitingCounts()]);
  return (
    <PurPage active="access" ctx={ctx} waiting={waiting} over="BUY · Admin" title="Student access" sub={<>Students don&apos;t see Purchases unless it&apos;s turned on for them here. Mentors, Leads and parents have it already.</>}>
      <section className="mt-6">
        <h2 className={sectionTitle}>Students</h2>
        <p className={`mb-3 mt-1 text-sm ${muted}`}>
          Turning it on lets the student open Purchases and do what their role allows (by default: see purchases, ask for one, check items in).
          {ctx.settings.submit_mode === "selected" && " Submitting is limited right now, so plain students also need Submit turned on in Permissions."}
          {(roleDefaults.student || roleDefaults.student_leader) && " Access is also on for a whole student role in the Permissions grid."}
        </p>
        <StudentAccessList appName="Purchases" students={rows} action={setStudentAccess} />
      </section>
    </PurPage>
  );
}
