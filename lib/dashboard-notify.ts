import "server-only";
import { createAdminClient } from "@/utils/supabase/admin";
import { siteUrl } from "@/lib/calendar/notify";
import { topicFor } from "@/lib/alerts";
import { amount, NUMS } from "@/lib/dashboard";

// Dashboard alerts: timers, countdowns, number limits, urgent team announcements, polls, shout-outs and match calls. Postgres works out what to send and to
// whom (dash_send_batch); this sends it by phone push (ntfy) and email (Resend). It runs right after a change
// (/api/dashboard/alerts) and in the background job, which also checks the numbers.
//
// A timer's phone message is handed to ntfy when the timer starts, with the time to deliver it, so it's on time without this site
// having to wake up. `seq` names it, so pausing or changing the timer replaces or cancels it. ntfy holds messages for up to 3 days.
// Members switch them off with notification_prefs.dash_email / dash_push, and the team's with dash_team.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

interface Msg {
  to: string[]; title?: string; message?: string; phone?: boolean; email?: boolean; team?: boolean; urgent?: boolean;
  at?: string | null; seq?: string; cancel?: boolean;
  /** An ntfy tag, and where on the dashboard the message leads. */
  tag?: string; hash?: string;
  src?: string; op?: "below" | "above"; val?: number; now?: number;
}

/** `numbers`: also check the alerts that watch a number. The background job does. */
export async function sendDashboardAlerts(numbers = false): Promise<number | "skipped"> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("dash_send_batch", { p_numbers: numbers });
  if (error) {
    if (/dash_send_batch/.test(error.message)) return "skipped"; // migration 0098 not run yet
    console.error("[dashboard] alert batch failed", error.message);
    return 0;
  }
  const list = (data ?? []) as Msg[];
  const ids = [...new Set(list.flatMap((m) => m.to))];
  if (!ids.length) return 0;
  const [{ data: people }, { data: prefs }] = await Promise.all([
    admin.from("profiles").select("id, email").in("id", ids).eq("status", "active"),
    admin.from("notification_prefs").select("*").in("user_id", ids),
  ]);
  const who = new Map((people ?? []).map((p) => [p.id as string, p.email as string | null]));
  const prefOf = new Map((prefs ?? []).map((p) => [p.user_id as string, p]));
  const resendKey = process.env.RESEND_API_KEY;
  const from = process.env.TASKS_FROM_EMAIL || process.env.TRAINING_FROM_EMAIL || process.env.RECRUITING_FROM_EMAIL || "Platy Pirates <onboarding@resend.dev>";
  const server = (process.env.NTFY_SERVER || "https://ntfy.sh").replace(/\/$/, "");
  const jobs: Promise<unknown>[] = [];
  let sent = 0;
  for (const m of list) {
    const link = `${siteUrl()}/portal/dashboard${m.team || m.urgent ? "#team" : m.hash ?? ""}`;
    const n = m.src ? NUMS[m.src] : undefined;
    const message = n ? `${amount(Number(m.now), n.money)} ${n.short}, ${m.op} your limit of ${amount(Number(m.val), n.money)}.` : m.message ?? "";
    for (const id of m.to) {
      if (!who.has(id)) continue;
      const pr = prefOf.get(id), topic = topicFor(pr, "dashboard"), email = who.get(id);
      if (m.phone && topic && m.cancel) {
        jobs.push(fetch(`${server}/${encodeURIComponent(topic)}/${encodeURIComponent(m.seq!)}`, { method: "DELETE" }).then((r) => { if (!r.ok) console.error("[dashboard] ntfy cancel failed", r.status); }));
      } else if (m.phone && topic && pr?.dash_push !== false) {
        sent++;
        jobs.push(fetch(server, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            topic, title: m.title, message, click: link, tags: [m.tag ? m.tag : m.urgent ? "loudspeaker" : n ? "chart_with_upwards_trend" : "alarm_clock"],
            ...(m.urgent || m.tag === "rotating_light" ? { priority: 4 } : {}), ...(m.seq ? { sequence_id: m.seq } : {}), ...(m.at ? { delay: String(Math.ceil(Date.parse(m.at) / 1000)) } : {}),
          }),
        }).then((r) => { if (!r.ok) console.error("[dashboard] ntfy failed", r.status); }));
      }
      if (m.email && !m.cancel && resendKey && email && pr?.dash_email !== false) {
        sent++;
        jobs.push(fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            from, to: [email], subject: m.title,
            html: `<div style="font-family:system-ui,sans-serif"><h2 style="margin:0 0 6px;font-size:18px">${esc(m.title ?? "")}</h2><p style="margin:0 0 16px;white-space:pre-wrap">${esc(message)}</p>
              <p><a href="${esc(link)}">Open the dashboard →</a></p><p style="color:#777;font-size:12px">Turn these off in Settings, under My Notifications.</p></div>`,
          }),
        }).then(async (r) => { if (!r.ok) console.error("[dashboard] Resend failed", r.status, await r.text()); }));
      }
    }
  }
  await Promise.allSettled(jobs);
  return sent;
}
