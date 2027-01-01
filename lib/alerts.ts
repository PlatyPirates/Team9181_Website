/** The email and phone switches in notification_prefs, one pair per app. */
export const ALERT_COLUMNS = [
  "cal_alert_email", "cal_alert_push", "att_email", "att_push", "evt_email", "evt_push", "tsk_email", "tsk_push", "chk_email", "chk_push", "trn_email", "trn_push",
  "pur_email", "pur_push", "inv_email", "inv_push", "sub_email", "sub_push", "doc_email", "doc_push", "dash_email", "dash_push", "join_email", "join_push",
] as const;
export type AlertColumn = (typeof ALERT_COLUMNS)[number];

/** Alerts that can go to a phone topic of their own. Same names as the rows in Settings → My Notifications. */
export const TOPIC_KEYS = ["reminders", "calendar", "attendance", "events", "tasks", "checklists", "training", "purchases", "inventory", "finances", "documentation", "dashboard", "join"] as const;
export type TopicKey = (typeof TOPIC_KEYS)[number];
/** notification_prefs.ntfy_topics: the name while a row's own topic is on, {off: name} once it's turned off, nothing if never used. */
export type TopicMap = Partial<Record<TopicKey, string | { off: string }>>;
export const TOPIC_RULE = /^[A-Za-z0-9_-]{6,64}$/;
export const TOPIC_ERROR = "Topic name: 6–64 letters, numbers, dashes or underscores.";

/** Where to send someone's phone alerts of one kind: its own topic if that's on, else their main topic. Null when phone alerts are off. */
export function topicFor(prefs: Record<string, unknown> | null | undefined, key: TopicKey): string | null {
  if (!prefs?.ntfy_enabled || !prefs.ntfy_topic) return null;
  const own = (prefs.ntfy_topics as TopicMap | null | undefined)?.[key];
  return typeof own === "string" && own ? own : (prefs.ntfy_topic as string);
}
