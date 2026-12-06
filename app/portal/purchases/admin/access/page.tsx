import type { Metadata } from "next";
import { requirePur, waitingCounts } from "@/lib/purchases-server";
import { loadStudentAccess } from "@/lib/app-access";
import StudentAccessList from "@/components/portal/StudentAccessList";
import { setStudentAccess } from "../actions";
import { PageHead, PurNav, muted, sectionTitle } from "../../_components/ui";

export const metadata: Metadata = { title: "Student access · Purchases" };

export default async function PurStudentAccessPage() {
  const ctx = await requirePur("/portal/purchases/admin/access", ["grant_access", "manage_permissions"]);
  const [{ rows, roleDefaults }, waiting] = await Promise.all([loadStudentAccess("pur"), waitingCounts()]);
  return (
    <main className="mx-auto max-w-[1100px] px-6 py-10">
      <PageHead eyebrowText="BUY · Admin" title="Student access">
        Students don&apos;t see Purchases unless it&apos;s turned on for them here. Mentors, Leads and parents have it already.
      </PageHead>
      <PurNav active="access" can={ctx.can} waiting={waiting} />
      <section className="mt-6">
        <h2 className={sectionTitle}>Students</h2>
        <p className={`mb-3 mt-1 text-sm ${muted}`}>
          Turning it on lets the student open Purchases and do what their role allows (by default: see purchases, ask for one, check items in).
          {ctx.settings.submit_mode === "selected" && " Submitting is limited right now, so plain students also need Submit turned on in Permissions."}
          {(roleDefaults.student || roleDefaults.student_leader) && " Access is also on for a whole student role in the Permissions grid."}
        </p>
        <StudentAccessList appName="Purchases" students={rows} action={setStudentAccess} />
      </section>
    </main>
  );
}
