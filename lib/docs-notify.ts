import "server-only";
import { createAdminClient } from "@/utils/supabase/admin";
import { siteUrl } from "@/lib/calendar/notify";
import { topicFor } from "@/lib/alerts";

// Documentation alerts: a doc you own is past its check-by date, or a doc you asked for is ready. Postgres
// queues them (doc_alerts); the background job sends what's waiting as one message per person, by email (Resend)
// and phone push (ntfy). Members switch them off with notification_prefs.doc_email / doc_push.

const DAILY_HOUR = 15; // 3 PM Chicago, like the other apps' daily alerts
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

interface Alert { to: string; kind: "due" | "ready"; code: string; title: string; message: string | null }
const line = (a: Alert) => (a.kind === "due" ? `${a.title}: past its check-by date` : `${a.title}: answers “${a.message ?? "your question"}”`);

export async function runDocAlerts(): Promise<number | "skipped"> {
  const admin = createAdminClient();
  const { data: claimed } = await admin.rpc("claim_daily_job", { p_job: "doc_daily", p_hour: DAILY_HOUR });
  if (claimed === true) await admin.rpc("doc_daily");
  const { data: batch, error } = await admin.rpc("doc_alert_batch");
  if (error) return "skipped"; // migration 0086 not run yet
  const byPerson = new Map<string, Alert[]>();
  for (const a of (batch ?? []) as Alert[]) byPerson.set(a.to, [...(byPerson.get(a.to) ?? []), a]);
  if (!byPerson.size) return 0;

  const ids = [...byPerson.keys()];
  const [{ data: people }, { data: prefs }] = await Promise.all([
    admin.from("profiles").select("id, email, status").in("id", ids),
    admin.from("notification_prefs").select("*").in("user_id", ids),
  ]);
  const prefOf = new Map((prefs ?? []).map((p) => [p.user_id as string, p]));
  const resendKey = process.env.RESEND_API_KEY;
  const from = process.env.TRAINING_FROM_EMAIL || process.env.RECRUITING_FROM_EMAIL || "Platy Pirates <onboarding@resend.dev>";
  const ntfyServer = (process.env.NTFY_SERVER || "https://ntfy.sh").replace(/\/$/, "");
  const base = siteUrl(), at = (a: Alert) => `${base}/portal/documentation/d/${encodeURIComponent(a.code)}`;
  const jobs: Promise<unknown>[] = [];
  let sent = 0;
  for (const p of people ?? []) {
    if (p.status !== "active") continue;
    const list = byPerson.get(p.id as string)!, one = list.length === 1 ? list[0]! : null, pr = prefOf.get(p.id as string), due = list.filter((a) => a.kind === "due").length;
    const title = one ? (one.kind === "due" ? `Is this doc still right? ${one.title}` : `The doc you asked for is ready: ${one.title}`) : due === list.length ? `${due} of your docs need a check` : due ? `${list.length} docs for you to look at` : `${list.length} docs you asked for are ready`;
    if (pr?.doc_email !== false && resendKey && p.email) {
      sent++;
      jobs.push(fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from, to: [p.email], subject: title,
          html: `<div style="font-family:system-ui,sans-serif">
            <h2 style="margin:0 0 8px">${esc(title)}</h2>
            <ul style="padding-left:18px">${list.map((a) => `<li><a href="${esc(at(a))}">${esc(a.title)}</a>${esc(line(a).slice(a.title.length))}</li>`).join("")}</ul>
            ${due ? "<p>Open it, fix anything that's changed, then set a new check-by date. If you can't check docs yourself, ask a mentor to.</p>" : ""}
            <p style="color:#777;font-size:12px">You get these for docs you own and docs you asked for. Turn them off in the portal under Settings, My Notifications.</p>
          </div>`,
        }),
      }).then(async (r) => { if (!r.ok) console.error("[docs] Resend failed", r.status, await r.text()); }));
    }
    const topic = topicFor(pr, "documentation");
    if (pr?.doc_push !== false && topic) {
      sent++;
      jobs.push(fetch(ntfyServer, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic, title, message: list.slice(0, 8).map(line).join("\n") + (list.length > 8 ? `\n+${list.length - 8} more` : ""), click: one ? at(one) : `${base}/portal/documentation`, tags: ["page_facing_up"] }),
      }).then((r) => { if (!r.ok) console.error("[docs] ntfy failed", r.status); }));
    }
  }
  await Promise.allSettled(jobs);
  return sent;
}
