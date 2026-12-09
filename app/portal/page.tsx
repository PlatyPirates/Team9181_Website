import type { Metadata } from "next";
import Link from "next/link";
import { requireMember, roleLabel } from "@/lib/auth";
import { myMissingFields } from "@/lib/profile-server";
import { appsFor } from "@/lib/app-access";
import PortalTile from "@/components/PortalTile";
import AttTileCheckIn from "@/components/AttTileCheckIn";
import { clock, type MeetingWindow } from "@/lib/attendance";
import { createClient } from "@/utils/supabase/server";

/** "2 assigned · 1 due soon" for the Training tile. */
async function trainingNote(memberId: string): Promise<string | null> {
  try {
    const sb = await createClient();
    const { data } = await sb.rpc("trn_assigned_to", { uid: memberId });
    const open = ((data ?? []) as { due_on: string | null; status: string }[]).filter((a) => a.status !== "completed");
    if (!open.length) return null;
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
    const soon = new Date(Date.now() + 3 * 86400000).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
    const overdue = open.filter((a) => a.due_on && a.due_on < today).length;
    const dueSoon = open.filter((a) => a.due_on && a.due_on >= today && a.due_on <= soon).length;
    return [`${open.length} assigned`, overdue ? `${overdue} overdue` : null, dueSoon ? `${dueSoon} due soon` : null].filter(Boolean).join(" · ");
  } catch {
    return null;
  }
}

/** Attendance tile: a Check in button while a meeting's check-in window is open (or opens today). */
async function attendanceTile(memberId: string, role: string): Promise<{ note: string | null; ok?: boolean; action: React.ReactNode } | null> {
  try {
    const sb = await createClient();
    const [{ data: win }, { data: open }, { data: s }] = await Promise.all([
      sb.rpc("att_my_window"),
      sb.from("att_sessions").select("started_at, kind").eq("member_id", memberId).is("ended_at", null).maybeSingle(),
      sb.from("att_settings").select("student_kiosk_only").maybeSingle(),
    ]);
    const meeting = win as MeetingWindow | null;
    const tracking = open?.kind === "tracked" ? "Tracking hours now" : null;
    if (!meeting) return tracking ? { note: tracking, action: null } : null;
    const inMeeting = open?.kind === "meeting";
    const blocked = role === "student" && !!s?.student_kiosk_only;
    return {
      ok: inMeeting,
      note: inMeeting ? `On deck for ${meeting.title}` : tracking ?? `${meeting.title}: check-in ${meeting.open ? "open" : `opens ${clock(meeting.opens_at)}`}`,
      action: inMeeting ? null : <AttTileCheckIn meeting={meeting} inMeeting={false} blocked={blocked} />,
    };
  } catch {
    return null;
  }
}

export const metadata: Metadata = { title: "Portal" };

export default async function PortalDashboard() {
  const m = await requireMember("/portal");
  const apps = await appsFor(m);
  const r = await myMissingFields(m);
  const locked = m.role !== "lead" && !!r && r.missing.length > 0;
  const trnNote = apps.some((a) => a.key === "training") ? await trainingNote(m.id) : null;
  const att = apps.some((a) => a.key === "attendance") && !locked ? await attendanceTile(m.id, m.role) : null;
  return (
    <main className="mx-auto max-w-[1200px] px-4 py-8 sm:px-6 sm:py-10">
      <div className="mb-10">
        <span className="font-mono text-[0.72rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">
          {roleLabel(m)}
        </span>
        <h1 className="mt-1 font-display text-3xl font-extrabold sm:text-4xl text-[color:var(--p-text)]">
          Welcome back, {m.full_name?.split(" ")[0] || m.username}!
        </h1>
        <p className="mt-2 max-w-xl text-[color:var(--p-text-muted)]">
          Pick an app to pick up where you left off.
        </p>
      </div>
      {r && r.missing.length > 0 ? <ProfileNudge missing={r.missing} total={r.total} locked={locked} /> : null}
      <div className="mb-4 flex items-center gap-3">
        <span className="font-mono text-[0.72rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">Your apps</span>
        <span className="h-px flex-1 bg-[color:var(--p-border)]" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4">
        {apps.map((app) => (
          <PortalTile key={app.key} app={app} locked={locked && app.key !== "profile"} note={app.key === "training" ? trnNote : app.key === "attendance" ? att?.note ?? null : null}
            noteTone={app.key === "attendance" && att?.ok ? "ok" : undefined}
            action={app.key === "attendance" ? att?.action : undefined} />
        ))}
      </div>
    </main>
  );
}

function ProfileNudge({ missing, total, locked }: { missing: string[]; total: number; locked: boolean }) {
  const pct = total ? Math.round(((total - missing.length) / total) * 100) : 100;
  return (
    <Link
      href="/portal/profile?setup=1"
      className="portal-surface mb-8 flex flex-wrap items-center gap-4 rounded-xl border-2 border-[color:var(--p-accent-strong)] bg-[color:var(--p-surface)] p-5 text-[color:var(--p-text)] no-underline hover:border-[color:var(--p-accent)]"
    >
      <div className="min-w-0 flex-1">
        <div className="font-display text-lg font-extrabold">
          {locked ? "Finish your profile to unlock your apps" : "Finish your profile"} ({pct}% done)
        </div>
        <div className="mt-0.5 text-sm text-[color:var(--p-text-muted)]">
          {missing.length} required {missing.length === 1 ? "item" : "items"} left: {missing.slice(0, 4).join(", ")}
          {missing.length > 4 ? ` and ${missing.length - 4} more` : ""}.
          {locked ? " We'll walk you through each one; it only takes a few minutes." : ""}
        </div>
        <div className="mt-2 h-2 max-w-md overflow-hidden rounded-full bg-[color:var(--p-hint-bg)]">
          <div className="h-full rounded-full bg-[color:var(--p-cta-bg)]" style={{ width: `${pct}%` }} />
        </div>
      </div>
      <span className="rounded-lg bg-[color:var(--p-cta-bg)] px-4 py-2 font-semibold text-[color:var(--p-cta-text)]">
        {locked ? "Start →" : "Open profile →"}
      </span>
    </Link>
  );
}
