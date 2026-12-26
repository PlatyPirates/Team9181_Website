import type { Metadata } from "next";
import { Suspense } from "react";
import { getAuthUser, requireMember, type Member } from "@/lib/auth";
import { createClient } from "@/utils/supabase/server";
import { loadProfile } from "@/lib/profile-server";
import ProfileView from "@/components/profile/ProfileView";
import Link from "next/link";
import PhoneSetup from "@/components/portal/PhoneSetup";
import { suggestTopic, teamInboxAddress } from "@/lib/alerts-server";
import AlertsForm from "./AlertsForm";
import TeamInboxForm from "./TeamInboxForm";
import { ALERT_KINDS, TEAM_EMAIL_KINDS } from "@/lib/recruiting";
import UsernameApprovals from "@/components/profile/UsernameApprovals";
import InterestFormPrompt from "@/components/profile/InterestFormPrompt";

export const metadata: Metadata = { title: "Profile" };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; email?: string; setup?: string; from?: string; username?: string }>;
}) {
  const me = await requireMember("/portal/profile");
  const sp = await searchParams;
  const tab = sp.tab === "history" ? "history" : "profile";
  // Only send people back to another portal page, never off-site.
  const from = sp.from && /^\/portal\/[a-z0-9/_-]*$/i.test(sp.from) && !sp.from.startsWith("/portal/profile") ? sp.from : null;
  const setup = { redirected: sp.setup === "1", from };
  return (
    <main className="mx-auto max-w-[1200px] px-6 py-10">
      {tab === "profile" && (
        <Suspense fallback={null}>
          <InterestFormPrompt me={me} />
        </Suspense>
      )}
      <Suspense fallback={<p className="text-[color:var(--p-text-muted)]">Loading your profile…</p>}>
        <MyProfile me={me} tab={tab} setup={setup} emailNotice={sp.email ?? null} />
      </Suspense>

      {me.role !== "lead" && tab === "profile" && (
        <Suspense fallback={null}>
          <UsernameApprovals me={me} heading="Username requests" />
        </Suspense>
      )}

      {tab === "profile" && (
        <section id="alerts" className="mt-10 scroll-mt-24">
          <h2 className="mb-2 font-display text-2xl font-extrabold text-[color:var(--p-text)]">Notifications</h2>
          <p className="mb-4 max-w-2xl text-[color:var(--p-text-muted)]">
            Which alerts you get, by email and on your phone, is in{" "}
            <Link href="/portal/settings" className="text-[color:var(--p-accent)] underline">Settings</Link>, for every app in one list. Phone alerts are set up once, here or there.
          </p>
          <Suspense fallback={<p className="text-[color:var(--p-text-muted)]">Loading…</p>}>
            <Alerts me={me} />
          </Suspense>
        </section>
      )}

      <a href="/portal" className="mt-10 inline-block font-mono text-xs uppercase tracking-[0.14em] text-[color:var(--p-accent)] hover:text-[color:var(--p-accent-strong)]">
        ← Back to portal
      </a>
    </main>
  );
}

async function MyProfile({
  me,
  tab,
  setup,
  emailNotice,
}: {
  me: Member;
  tab: "profile" | "history";
  setup: { redirected: boolean; from: string | null };
  emailNotice: string | null;
}) {
  const sb = await createClient();
  const [loaded, { data: requests }, { data: parentRequests }, user, { data: usernameRequest }] = await Promise.all([
    loadProfile(me, me.id),
    sb
      .from("guardian_link_requests")
      .select("id, student_name, created_at")
      .eq("parent_id", me.id)
      .eq("status", "pending")
      .order("created_at"),
    me.role === "student"
      ? sb
          .from("guardian_link_requests")
          .select("id, parent_name, created_at")
          .eq("student_id", me.id)
          .is("parent_id", null)
          .eq("status", "pending")
          .order("created_at")
      : Promise.resolve({ data: [] }),
    getAuthUser(),
    sb.from("username_requests").select("id, new_username").eq("user_id", me.id).eq("status", "pending").maybeSingle(),
  ]);
  if (!loaded) return <p className="text-[color:var(--p-text-muted)]">We couldn&apos;t load your profile.</p>;
  return <ProfileView me={me} p={loaded} tab={tab} basePath="/portal/profile" pendingRequests={requests ?? []} parentRequests={(parentRequests ?? []) as { id: string; parent_name: string; created_at: string }[]} setup={setup} account={{
        email: user?.email ?? me.email,
        pendingEmail: user?.new_email ?? null,
        emailNotice,
        usernameRequest: (usernameRequest as { id: string; new_username: string } | null) ?? null,
      }} />;
}

async function Alerts({ me }: { me: Member }) {
  const sb = await createClient();
  const lead = me.role === "lead";
  const [{ data: prefs }, { data: team }] = await Promise.all([
    sb.from("notification_prefs").select("*").eq("user_id", me.id).maybeSingle(),
    lead ? sb.from("team_alert_settings").select("email_kinds").maybeSingle() : Promise.resolve({ data: null }),
  ]);
  return (
    <div className="max-w-2xl space-y-6">
      <div className="portal-surface rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-6 text-[color:var(--p-text)]">
        <PhoneSetup on={!!prefs?.ntfy_enabled} topic={(prefs?.ntfy_topic as string | null) ?? null} suggested={suggestTopic(me.username)} />
      </div>
      {lead && (
        <>
          <AlertsForm prefs={{ email: prefs?.join_email !== false, push: prefs?.join_push !== false, kinds: (prefs?.kinds as string[] | undefined) ?? [...ALERT_KINDS] }} />
          <TeamInboxForm kinds={(team?.email_kinds as string[] | undefined) ?? [...TEAM_EMAIL_KINDS]} address={teamInboxAddress()} ready={!!team} />
        </>
      )}
    </div>
  );
}
