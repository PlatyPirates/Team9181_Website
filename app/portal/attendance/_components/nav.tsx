// Attendance tabs (server component: counts waiting fix requests for the badge).
import Link from "next/link";
import { Fragment } from "react";
import { createClient } from "@/utils/supabase/server";
import { AdminTabsLabel } from "@/app/portal/sponsors/_components/ui";
import { MobileTabMenu } from "@/components/portal/MobileTabMenu";
import type { AttContext } from "@/lib/attendance";

// Waiting fixes this person can decide. Deletions of a student's entry go to any other mentor or Lead.
function fixCount(sb: Awaited<ReturnType<typeof createClient>>, ctx: AttContext) {
  const adult = ["mentor", "lead"].includes(ctx.me.role);
  if (!ctx.can("approve") && !adult) return null;
  let q = sb.from("att_fix_requests").select("id", { count: "exact", head: true }).eq("status", "pending").neq("member_id", ctx.me.id)
    .or(`requested_by.is.null,requested_by.neq.${ctx.me.id}`);
  if (!adult) q = q.neq("kind", "delete");
  if (!ctx.can("approve")) q = q.eq("kind", "delete");
  return q;
}

export type AttTab = "home" | "board" | "requests" | "away" | "me" | "people" | "metrics" | "kiosks" | "permissions" | "settings";

export async function AttNav({ active, ctx }: { active: AttTab; ctx: AttContext }) {
  let waiting = 0;
  const sb = await createClient();
  const [fixes, hrs] = await Promise.all([
    fixCount(sb, ctx),
    ctx.can("approve_hours") ? sb.rpc("att_track_pending_count") : null,
  ]);
  waiting = (fixes?.count ?? 0) + Number(hrs?.data ?? 0);
  const approver = ctx.can("approve") || ctx.can("approve_hours");
  const use = ctx.can("use");
  const links: { key: AttTab; href: string; label: string; show: boolean; badge?: number; admin?: boolean }[] = [
    { key: "home", href: "/portal/attendance", label: "Home", show: true },
    { key: "board", href: "/portal/attendance/board", label: "Hours", show: true },
    { key: "requests", href: "/portal/attendance/requests", label: approver ? "Requests" : "My requests", show: use || approver, badge: waiting },
    { key: "away", href: "/portal/attendance/away", label: "Away", show: use },
    { key: "me", href: "/portal/attendance/me", label: use ? "My hours" : "My students", show: use || ctx.students.length > 0 },
    { key: "people", href: "/portal/attendance/people", label: "People", show: ctx.can("see_history") || ctx.can("metrics") },
    { key: "metrics", href: "/portal/attendance/metrics", label: "Metrics", show: ctx.can("metrics") },
    { key: "kiosks", href: "/portal/attendance/kiosks", label: "Kiosks", show: ctx.can("run_kiosk"), admin: true },
    { key: "permissions", href: "/portal/attendance/admin", label: "Permissions", show: ctx.can("manage_permissions"), admin: true },
    { key: "settings", href: "/portal/attendance/admin/settings", label: "Settings", show: ctx.can("settings"), admin: true },
  ];
  const shown = links.filter((l) => l.show);
  return (
    <>
    <MobileTabMenu items={shown} active={active} label="Attendance / Hours" />
    <nav className="mt-6 hidden flex-wrap gap-1.5 border-b border-[color:var(--p-border)] pb-3 sm:flex" aria-label="Attendance / Hours">
      {shown.map((l, i) => (
        <Fragment key={l.key}>
          {l.admin && !shown[i - 1]?.admin && <AdminTabsLabel />}
          <Link
            href={l.href}
            aria-current={l.key === active ? "page" : undefined}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-mono text-xs uppercase tracking-[0.12em] ${
              l.key === active
                ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]"
                : "text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)]"
            }`}
          >
            {l.label}
            {!!l.badge && <span className="rounded-full bg-[#b91c1c] px-1.5 text-[0.6rem] text-white">{l.badge}</span>}
          </Link>
        </Fragment>
      ))}
    </nav>
    </>
  );
}
