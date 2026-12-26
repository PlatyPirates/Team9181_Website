import "server-only";
import { createAdminClient } from "@/utils/supabase/admin";
import { siteUrl } from "@/lib/calendar/notify";
import { remove } from "@/lib/files";
import { taskHref } from "@/lib/tasks";

// Tasks alerts. Postgres queues them (tsk_alerts) already limited to who should hear and what they
// haven't muted; this sends what's queued by email (Resend) and phone push (ntfy). It runs right
// after a change (/api/tasks/notify) and in the background job, which also adds the daily due and
// late reminders. Members switch them off with notification_prefs.tsk_email / tsk_push.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

interface Row { to: string; kind: string; title: string; message: string | null; n: number }

export async function runTaskAlerts(): Promise<number | "skipped"> {
  const admin = createAdminClient();
  const { data: st, error } = await admin.from("tsk_settings").select("due_hour").maybeSingle();
  if (error || !st) return "skipped"; // migration 0066 not run yet
  const { data: due } = await admin.rpc("claim_daily_job", { p_job: "tsk_due", p_hour: st.due_hour });
  if (due === true) {
    const { error: e } = await admin.rpc("tsk_daily");
    if (e) console.error("[tasks] daily reminders failed", e.message);
    // Deleted things can be restored for 30 days; after that they go for good, files included.
    const { data: old, error: x } = await admin.rpc("tsk_trash_expire");
    if (x) console.error("[tasks] emptying Deleted failed", x.message);
    else if ((old as string[]).length) {
      const { error: f } = await remove(admin, "tasks", old as string[]);
      if (f) console.error("[tasks] file delete failed", f.message);
    }
  }
  return sendTaskAlerts();
}

/** Sends everything queued: one message per person. */
export async function sendTaskAlerts(): Promise<number> {
  const admin = createAdminClient();
  const { data: batch, error } = await admin.rpc("tsk_alert_batch");
  if (error) { console.error("[tasks] alert batch failed", error.message); return 0; }
  const rows = (batch ?? []) as Row[];
  if (!rows.length) return 0;
  const byPerson = new Map<string, Row[]>();
  for (const r of rows) byPerson.set(r.to, [...(byPerson.get(r.to) ?? []), r]);
  const ids = [...byPerson.keys()];
  const [{ data: people }, { data: prefs }] = await Promise.all([
    admin.from("profiles").select("id, email, status").in("id", ids),
    admin.from("notification_prefs").select("user_id, tsk_email, tsk_push, ntfy_enabled, ntfy_topic").in("user_id", ids),
  ]);
  const prefOf = new Map((prefs ?? []).map((p) => [p.user_id as string, p]));
  const resendKey = process.env.RESEND_API_KEY;
  const from = process.env.TASKS_FROM_EMAIL || process.env.TRAINING_FROM_EMAIL || process.env.RECRUITING_FROM_EMAIL || "Platy Pirates <onboarding@resend.dev>";
  const ntfyServer = (process.env.NTFY_SERVER || "https://ntfy.sh").replace(/\/$/, "");
  const base = siteUrl();
  const jobs: Promise<unknown>[] = [];
  let sent = 0;
  for (const p of people ?? []) {
    if (p.status !== "active") continue;
    const list = byPerson.get(p.id as string) ?? [];
    const pr = prefOf.get(p.id as string);
    const title = list.length === 1 ? list[0]!.title : `${list.length} task updates`;
    const link = list.length === 1 ? `${base}${taskHref(list[0]!.n)}` : `${base}/portal/tasks`;
    if (pr?.tsk_email !== false && resendKey && p.email) {
      sent++;
      jobs.push(fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from, to: [p.email], subject: title,
          html: `<div style="font-family:system-ui,sans-serif">
            ${list.map((r) => `<h2 style="margin:0 0 4px;font-size:18px"><a href="${esc(`${base}${taskHref(r.n)}`)}">${esc(r.title)}</a></h2><p style="margin:0 0 16px;white-space:pre-wrap">${esc(r.message ?? "")}</p>`).join("")}
            <p><a href="${esc(link)}">Open Tasks →</a></p>
            <p style="color:#777;font-size:12px">Choose which of these you get in Tasks, on My tasks under My alerts.</p>
          </div>`,
        }),
      }).then(async (r) => { if (!r.ok) console.error("[tasks] Resend failed", r.status, await r.text()); }));
    }
    if (pr?.tsk_push !== false && pr?.ntfy_enabled && pr?.ntfy_topic) {
      sent++;
      jobs.push(fetch(ntfyServer, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic: pr.ntfy_topic, title, click: link, tags: ["ballot_box_with_check"],
          message: list.length === 1 ? list[0]!.message || "Open the task" : list.slice(0, 8).map((r) => r.title).join("\n") + (list.length > 8 ? `\n+${list.length - 8} more` : ""),
        }),
      }).then((r) => { if (!r.ok) console.error("[tasks] ntfy failed", r.status); }));
    }
  }
  await Promise.allSettled(jobs);
  return sent;
}
