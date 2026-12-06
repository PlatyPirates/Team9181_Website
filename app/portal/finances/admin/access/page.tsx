import type { Metadata } from "next";
import { pendingRequests, requireFin } from "@/lib/finance-server";
import { loadStudentAccess } from "@/lib/app-access";
import StudentAccessList from "@/components/portal/StudentAccessList";
import { setStudentAccess } from "../actions";
import { FinNav, PageHead, muted, sectionTitle } from "../../_components/ui";

export const metadata: Metadata = { title: "Student access · Finances" };

export default async function FinStudentAccessPage() {
  const ctx = await requireFin("/portal/finances/admin/access", ["grant_access", "manage_permissions"]);
  const [{ rows, roleDefaults }, pending] = await Promise.all([loadStudentAccess("fin"), pendingRequests(ctx)]);
  return (
    <main className="mx-auto max-w-[1100px] px-6 py-10">
      <PageHead eyebrowText="FIN · Admin" title="Student access">
        Students don&apos;t see Finances unless it&apos;s turned on for them here. Mentors, Leads and parents have it already.
      </PageHead>
      <FinNav active="access" can={ctx.can} pending={pending} />
      <section className="mt-6">
        <h2 className={sectionTitle}>Students</h2>
        <p className={`mb-3 mt-1 text-sm ${muted}`}>
          Turning it on lets the student open Finances and see what their role allows (by default, the season summary).
          {(roleDefaults.student || roleDefaults.student_leader) && " Access is also on for a whole student role in the Permissions grid."}
        </p>
        <StudentAccessList appName="Finances" students={rows} action={setStudentAccess} />
      </section>
    </main>
  );
}
