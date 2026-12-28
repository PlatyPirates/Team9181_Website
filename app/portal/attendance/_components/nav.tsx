// Every Attendance page: its tabs, heading and content (server component: counts waiting requests for the badge).
import type { ReactNode } from "react";
import { createClient } from "@/utils/supabase/server";
import type { AttContext } from "@/lib/attendance";
import { AttShell, type AttLink, type AttTab } from "./shell";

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

export async function AttPage({ active, ctx, title, sub, actions, children }: { active: AttTab; ctx: AttContext; title: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  const sb = await createClient();
  const [fixes, hrs] = await Promise.all([
    fixCount(sb, ctx),
    ctx.can("approve_hours") ? sb.rpc("att_track_pending_count") : null,
  ]);
  const waiting = (fixes?.count ?? 0) + Number(hrs?.data ?? 0);
  const approver = ctx.can("approve") || ctx.can("approve_hours");
  const use = ctx.can("use");
  const links: (AttLink & { show: boolean })[] = [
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
  return (
    <AttShell links={links.filter((l) => l.show)} active={active} title={title} sub={sub} actions={actions}>{children}</AttShell>
  );
}
