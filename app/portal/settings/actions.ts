"use server";
// Settings saves alerts into notification_prefs, the same row every app's "My alerts" uses. Everything else on these pages
// saves through the app it belongs to, with that app's own actions.
import { refresh } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { requireMember, type Member } from "@/lib/auth";
import { ALERT_KINDS as TASK_KINDS } from "@/lib/tasks";
import { ALERT_KINDS as JOIN_KINDS } from "@/lib/recruiting";
import { ALERT_COLUMNS, TOPIC_ERROR, TOPIC_KEYS, TOPIC_RULE, type AlertColumn, type TopicKey, type TopicMap } from "@/lib/alerts";
import { sendTestPush } from "@/lib/recruiting-server";

type Result = { error?: string };

async function put(me: Member, row: Record<string, unknown>): Promise<Result> {
  const { error } = await (await createClient()).from("notification_prefs")
    .upsert({ user_id: me.id, ...row, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) return { error: error.message };
  refresh();
  return {};
}

/** Email and phone for one app. */
export async function saveAlert(email: AlertColumn, push: AlertColumn, v: { email: boolean; push: boolean }): Promise<Result> {
  const me = await requireMember("/portal/settings");
  if (!ALERT_COLUMNS.includes(email) || !ALERT_COLUMNS.includes(push)) return { error: "Unknown alert." };
  return put(me, { [email]: !!v.email, [push]: !!v.push });
}

/** Calendar event reminders. Off when neither email nor phone is on. */
export async function saveReminders(v: { email: boolean; push: boolean; minutes: number }): Promise<Result> {
  const me = await requireMember("/portal/settings");
  const on = !!v.email || !!v.push;
  return put(me, {
    cal_reminders: on,
    cal_reminder_minutes: [15, 60, 1440].includes(v.minutes) ? v.minutes : 60,
    // Turned off: leave the two boxes on Calendar's page as they were, for next time.
    ...(on ? { cal_reminder_email: !!v.email, cal_reminder_ntfy: !!v.push } : {}),
  });
}

/** Which kinds of task alerts are off. */
export async function saveTaskKinds(on: string[]): Promise<Result> {
  const me = await requireMember("/portal/settings");
  return put(me, { tsk_muted: TASK_KINDS.map((k) => k.key).filter((k) => !on.includes(k)) });
}

/** Parents: also get a copy of their student's Training alerts. */
export async function saveParentCopies(on: string[]): Promise<Result> {
  const me = await requireMember("/portal/settings");
  return put(me, { trn_parent: on.includes("parent") });
}

/** Also get what editors send from the Team Dashboard. */
export async function saveDashTeam(on: string[]): Promise<Result> {
  const me = await requireMember("/portal/settings");
  return put(me, { dash_team: on.includes("team") });
}

/** Leads: which Join Us forms, and new accounts, to hear about. */
export async function saveJoinKinds(on: string[]): Promise<Result> {
  const me = await requireMember("/portal/settings");
  if (me.role !== "lead") return { error: "Only Leads get these." };
  return put(me, { kinds: JOIN_KINDS.filter((k) => on.includes(k)) });
}

/** A phone topic just for one app's alerts, on or off. Off sends them to the main topic again and remembers the name for next time. */
export async function saveTopic(key: TopicKey, topic: string, on: boolean, test: boolean): Promise<Result> {
  const me = await requireMember("/portal/settings");
  const own = String(topic).trim();
  if (!TOPIC_KEYS.includes(key)) return { error: "Unknown alert." };
  if (!TOPIC_RULE.test(own)) return { error: TOPIC_ERROR };
  const { data, error } = await (await createClient()).from("notification_prefs").select("ntfy_topic, ntfy_topics").eq("user_id", me.id).maybeSingle();
  if (error) return { error: error.message };
  if (on && own === data?.ntfy_topic) return { error: "That's your main topic. Pick another name, or turn Own topic off." };
  const saved = await put(me, { ntfy_topics: { ...((data?.ntfy_topics as TopicMap | null) ?? {}), [key]: on ? own : { off: own } } });
  if (saved.error || !on || !test) return saved;
  return (await sendTestPush(own).catch(() => false)) ? {} : { error: "Saved, but ntfy didn't accept the test alert. Try again in a minute." };
}
