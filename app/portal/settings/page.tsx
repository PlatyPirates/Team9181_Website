import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { requireSettings } from "@/lib/settings-server";
import { suggestTopic, teamInboxAddress } from "@/lib/alerts-server";
import type { AlertColumn, TopicKey, TopicMap } from "@/lib/alerts";
import { ALERT_KINDS as TASK_KINDS } from "@/lib/tasks";
import { ALERT_KINDS as JOIN_KINDS, ALERT_LABEL, TEAM_EMAIL_KINDS } from "@/lib/recruiting";
import PhoneSetup from "@/components/portal/PhoneSetup";
import TeamInboxForm from "@/app/portal/profile/TeamInboxForm";
import { box, lbl } from "@/components/portal/look-classes";
import SettingsShell from "./_components/shell";
import NeedsMigration from "./_components/NeedsMigration";
import { AlertRow, HeadRow, KindsRow, ReminderRow } from "./_components/Alerts";

export const metadata: Metadata = { title: "My Notifications · Settings" };

export default async function NotificationsPage() {
  const { me, access } = await requireSettings("/portal/settings");
  const sb = await createClient();
  const [{ data }, { count: kids }, { data: team }] = await Promise.all([
    sb.from("notification_prefs").select("*").eq("user_id", me.id).maybeSingle(),
    sb.from("guardian_links").select("student_id", { count: "exact", head: true }).eq("parent_id", me.id),
    access.lead ? sb.from("team_alert_settings").select("email_kinds").maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const p = (data ?? {}) as Record<string, unknown>;
  // Nobody who hasn't saved anything is left out: every alert is on until it's turned off.
  const v = (email: AlertColumn, push: AlertColumn) => ({ email, push, value: { email: p[email] !== false, push: p[push] !== false } });
  const ready = !!(p.ntfy_enabled && p.ntfy_topic);
  const own = (p.ntfy_topics as TopicMap | undefined) ?? {};
  const phone = (key: TopicKey) => {
    const t = own[key];
    return { main: ready ? (p.ntfy_topic as string) : null, own: typeof t === "string" ? t : null, last: typeof t === "object" ? t.off : null };
  };
  const muted = (p.tsk_muted as string[] | undefined) ?? ["idea"];
  const open = (k: string) => access.open.includes(k);
  const training = { id: "training" as const, app: "training", what: "Assignments, due dates and sign-offs", ...v("trn_email", "trn_push"), phone: phone("training") };

  return (
    <SettingsShell access={access} tab="notifications" title="My Notifications"
      sub="Which alerts you get, and how. This only changes yours, nobody else's. Each switch is the same one the app has under My alerts, so changing it here changes it there.">
      {access.missing && <NeedsMigration />}
      <div className={`${box} mb-4 px-[18px] py-4`}>
        <div className="text-sm">
          <span className={lbl}>Email</span>
          <div className="mt-1 flex flex-wrap items-center gap-x-3"><span className="min-w-0 break-all">{me.email}</span>
            <Link href="/portal/profile" className="font-semibold text-[color:var(--p-accent)]! no-underline hover:underline!">Change</Link></div>
        </div>
        <div className="my-4 border-t border-[color:var(--t-row-line)]" />
        <PhoneSetup on={!!p.ntfy_enabled} topic={(p.ntfy_topic as string | null) ?? null} suggested={suggestTopic(me.username)} />
      </div>

      <div className={`${box} overflow-hidden`}>
        <HeadRow />
        <ReminderRow phone={phone("reminders")} value={{
          email: !!p.cal_reminders && p.cal_reminder_email === true, push: !!p.cal_reminders && p.cal_reminder_ntfy !== false,
          minutes: (p.cal_reminder_minutes as number | undefined) ?? 60,
        }} />
        <AlertRow id="calendar" app="calendar" what="Requests to approve, and answers to mine" {...v("cal_alert_email", "cal_alert_push")} phone={phone("calendar")} />
        {open("attendance") && <AlertRow id="attendance" app="attendance" what="Time fixes and forgotten check-outs" {...v("att_email", "att_push")} phone={phone("attendance")} />}
        {open("events") && <AlertRow id="events" app="events" what="Sign-ups, waitlists and shift reminders" {...v("evt_email", "evt_push")} phone={phone("events")} />}
        {open("tasks") && <KindsRow id="tasks" app="tasks" {...v("tsk_email", "tsk_push")} phone={phone("tasks")} kinds={TASK_KINDS} on={TASK_KINDS.map((k) => k.key).filter((k) => !muted.includes(k))} save="tasks" />}
        {open("checklists") && <AlertRow id="checklists" app="checklists" what="Items given to me, due soon, and stuck ones on lists I run" {...v("chk_email", "chk_push")} phone={phone("checklists")} />}
        {open("training") && (kids
          ? <KindsRow {...training} kinds={[{ key: "parent", label: "Also send me my student's training alerts" }]} on={p.trn_parent ? ["parent"] : []} save="training" />
          : <AlertRow {...training} />)}
        {open("purchases") && <AlertRow id="purchases" app="purchases" what="My requests, and ones waiting for me" {...v("pur_email", "pur_push")} phone={phone("purchases")} />}
        {open("inventory") && <AlertRow id="inventory" app="inventory" what="Parts I starred that are running low" {...v("inv_email", "inv_push")} phone={phone("inventory")} />}
        {open("finances") && <AlertRow id="finances" app="finances" what="Subscriptions about to renew" {...v("sub_email", "sub_push")} phone={phone("finances")} />}
        {open("documentation") && <AlertRow id="documentation" app="documentation" what="My docs that need a check, and docs I asked for" {...v("doc_email", "doc_push")} phone={phone("documentation")} />}
        <KindsRow id="dashboard" app="dashboard" what="My timers, countdowns and number alerts" {...v("dash_email", "dash_push")} phone={phone("dashboard")}
          kinds={[{ key: "team", label: "Also send me the Team Dashboard's announcements, polls and timers" }]} on={p.dash_team === false ? [] : ["team"]} save="dashboard" />
        {access.lead && <KindsRow id="join" app="recruiting" what="Join Us forms and new accounts" {...v("join_email", "join_push")} phone={phone("join")}
          kinds={JOIN_KINDS.map((k) => ({ key: k, label: ALERT_LABEL[k] }))} on={(p.kinds as string[] | undefined) ?? [...JOIN_KINDS]} save="join" />}
      </div>
      {ready && (
        <p className="!mb-0 mt-3 text-[13px] text-[color:var(--t-muted)]">Own topic sends an app&apos;s phone alerts to a separate ntfy topic, so you can mute it or give it its own sound. Off means they go to your main topic.</p>
      )}
      {!ready && <p className="!mb-0 mt-3 text-[13px] text-[color:var(--t-muted)]">The Phone and Own topic switches unlock once phone alerts are set up at the top.</p>}

      {access.lead && (
        <div id="inbox" className="mt-6 scroll-mt-24">
          <h2 className={`${lbl} mb-2`}>For the whole team</h2>
          <TeamInboxForm kinds={(team?.email_kinds as string[] | undefined) ?? [...TEAM_EMAIL_KINDS]} address={teamInboxAddress()} ready={!!team} />
        </div>
      )}
    </SettingsShell>
  );
}
