"use server";
import { refresh, revalidatePath, updateTag } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { requireLead, requireMember } from "@/lib/auth";
import { ALERT_KINDS, KINDS, STATUSES, TEAM_EMAIL_KINDS, cleanGoogleUrl, type InquiryStatus } from "@/lib/recruiting";
import { TOPIC_ERROR, TOPIC_RULE } from "@/lib/alerts";
import { SOURCES_TAG } from "@/lib/recruiting-sources";
import { sendTestPush } from "@/lib/recruiting-server";

export async function updateInquiry(formData: FormData) {
  const me = await requireLead("/portal/recruiting");
  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "") as InquiryStatus;
  const notes = String(formData.get("notes") ?? "").slice(0, 5000);
  if (!id || !(STATUSES as readonly string[]).includes(status)) return;
  const sb = await createClient();
  await sb.from("recruiting_inquiries").update({ status, notes: notes || null, handled_by: me.id }).eq("id", id);
  revalidatePath("/portal/recruiting");
}

export async function deleteInquiry(formData: FormData) {
  await requireLead("/portal/recruiting");
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  const sb = await createClient();
  await sb.from("recruiting_inquiries").delete().eq("id", id);
  revalidatePath("/portal/recruiting");
}

export interface SettingsState { ok?: string; error?: string }

export async function saveSources(_prev: SettingsState, formData: FormData): Promise<SettingsState> {
  await requireLead("/portal/recruiting/settings");
  const sb = await createClient();
  for (const kind of KINDS) {
    const mode = formData.get(`${kind}_mode`) === "google" ? "google" : "native";
    const rawForm = String(formData.get(`${kind}_form`) ?? "");
    const rawSheet = String(formData.get(`${kind}_sheet`) ?? "");
    const form = cleanGoogleUrl(rawForm);
    const sheet = cleanGoogleUrl(rawSheet);
    if (rawForm.trim() && !form) return { error: `The ${kind} Google Form link must be an https://docs.google.com or forms.gle link.` };
    if (rawSheet.trim() && !sheet) return { error: `The ${kind} Sheet link must be an https://docs.google.com link.` };
    if (mode === "google" && !form) return { error: `Add the Google Form link for ${kind}s, or switch them back to the website form.` };
    const { error } = await sb
      .from("recruiting_sources")
      .update({ mode, google_form_url: form, google_sheet_url: sheet, updated_at: new Date().toISOString() })
      .eq("kind", kind);
    if (error) return { error: error.message };
  }
  updateTag(SOURCES_TAG);
  revalidatePath("/portal/recruiting/settings");
  return { ok: "Saved. The Join Us page now uses these links." };
}

export async function regenerateSecret() {
  await requireLead("/portal/recruiting/settings");
  const sb = await createClient();
  const secret = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
  await sb.from("recruiting_secret").update({ secret, updated_at: new Date().toISOString() }).eq("id", 1);
  revalidatePath("/portal/recruiting/settings");
}

export interface PrefsState { ok?: string; error?: string }

/** Phone alerts for every app: the ntfy topic, on or off, and a test. Set in one place, Settings (also shown on Profile). */
export async function savePhone(_prev: PrefsState, formData: FormData): Promise<PrefsState> {
  const me = await requireMember("/portal/profile");
  const intent = formData.get("intent");
  const ntfy_topic = String(formData.get("ntfy_topic") ?? "").trim();
  if (intent !== "off" && !TOPIC_RULE.test(ntfy_topic)) return { error: TOPIC_ERROR };
  const sb = await createClient();
  const { error } = await sb.from("notification_prefs").upsert({
    user_id: me.id,
    // Turning phone alerts off keeps the topic, so turning them back on needs no new setup.
    ...(intent === "off" ? { ntfy_enabled: false } : { ntfy_enabled: true, ntfy_topic }),
    updated_at: new Date().toISOString(),
  }, { onConflict: "user_id" });
  if (error) return { error: error.message };
  refresh();
  if (intent === "off") return { ok: "Phone alerts are off." };
  if (intent !== "test") return { ok: "✓ Saved" };
  const ok = await sendTestPush(ntfy_topic).catch(() => false);
  return ok ? { ok: "Test alert sent. Check your phone." } : { error: "Saved, but ntfy didn't accept the test alert. Try again in a minute." };
}

/** Leads: Join Us forms and new portal accounts, which ones and how. */
export async function saveJoinAlerts(_prev: PrefsState, formData: FormData): Promise<PrefsState> {
  const me = await requireLead("/portal/profile");
  const sb = await createClient();
  const { error } = await sb.from("notification_prefs").upsert({
    user_id: me.id,
    kinds: ALERT_KINDS.filter((k) => formData.get(`kind_${k}`) === "on"),
    join_email: formData.get("join_email") === "on",
    join_push: formData.get("join_push") === "on",
    updated_at: new Date().toISOString(),
  }, { onConflict: "user_id" });
  if (error) return { error: error.message };
  refresh();
  return { ok: "✓ Saved" };
}

/** Which alert emails go to the team inbox. Shared by all Leads. */
export async function saveTeamEmailPrefs(_prev: PrefsState, formData: FormData): Promise<PrefsState> {
  const me = await requireLead("/portal/profile");
  const email_kinds = TEAM_EMAIL_KINDS.filter((k) => formData.get(`team_${k}`) === "on");
  const sb = await createClient();
  const { data, error } = await sb
    .from("team_alert_settings")
    .update({ email_kinds, updated_at: new Date().toISOString(), updated_by: me.id })
    .eq("id", true)
    .select("id");
  if (error) return { error: error.message };
  if (!data?.length) return { error: "Run migration 0020_team_alert_settings.sql in Supabase first." };
  refresh();
  return { ok: "✓ Saved for the whole team." };
}
