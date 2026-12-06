import type { Metadata } from "next";
import Link from "next/link";
import { requireMember, roleLabel } from "@/lib/auth";
import { myMissingFields } from "@/lib/profile-server";
import { visibleApps } from "@/lib/portal-apps";
import PortalTile from "@/components/PortalTile";

export const metadata: Metadata = { title: "Portal" };

export default async function PortalDashboard() {
  const m = await requireMember("/portal");
  const apps = visibleApps(m.role);
  const r = await myMissingFields(m);
  const locked = m.role !== "lead" && !!r && r.missing.length > 0;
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
          <PortalTile key={app.key} app={app} locked={locked && app.key !== "profile"} />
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
