import "server-only";
import { createAdminClient } from "@/utils/supabase/admin";
import { siteUrl } from "@/lib/calendar/notify";
import { shortDate } from "@/lib/funding";
import { money2 as money } from "@/lib/finance";
import { cycleUnit } from "@/lib/subscriptions";

// Subscriptions & Renewals reminders. Once a day (8 AM Chicago, on the Lead's background
// schedule) fin_sub_alert_batch() rolls auto-renewing subscriptions past their date forward,
// then returns what to remind about:
//   stage 1  "coming up": the reminder window (remind_days before next_due) has started
//   stage 2  "due today / expired": the date came and it doesn't renew itself
// Each person gets ONE digest, by email (Resend) and phone push (ntfy). Recipients are the
// subscription's owner plus everyone with the Finances "Subscriptions" permission.
// Members switch them off with notification_prefs.sub_email / sub_push (Finances > Subscriptions > My alerts).

const DAILY_HOUR = 8;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

interface Row {
  sub_id: string; name: string; kind: string; amount: number; next_due: string; auto_renew: boolean;
  cycle_months: number; stage: number; recipients: string[];
}

function line(r: Row): string {
  const cost = `${money(Number(r.amount))}/${cycleUnit(r.cycle_months)}`;
  const when = shortDate(r.next_due, true);
  if (r.stage === 2) return `${r.name}: ${r.kind === "renewal" ? "expires" : "is due"} ${when} and doesn't renew itself (${cost})`;
  return r.auto_renew
    ? `${r.name}: renews automatically on ${when} (${cost}). Cancel before then if we don't need it.`
    : `${r.name}: ${r.kind === "renewal" ? "expires" : "is due"} ${when} (${cost}). Renew it before then.`;
}

export async function runSubscriptionAlerts(): Promise<number | "skipped"> {
  const admin = createAdminClient();
  const { data: claimed, error: claimErr } = await admin.rpc("claim_daily_job", { p_job: "fin_subscriptions", p_hour: DAILY_HOUR });
  if (claimErr || claimed !== true) return "skipped";
  const { data: batch, error } = await admin.rpc("fin_sub_alert_batch");
  if (error) { console.error("[subscriptions] alert batch failed", error.message); return 0; }
  const rows = ((batch ?? []) as Row[]).filter((r) => r.recipients?.length);
  if (!rows.length) return 0;

  const byPerson = new Map<string, Row[]>();
  for (const r of rows) for (const uid of r.recipients) byPerson.set(uid, [...(byPerson.get(uid) ?? []), r]);
  const ids = [...byPerson.keys()];
  const [{ data: people }, { data: prefs }] = await Promise.all([
    admin.from("profiles").select("id, email, status").in("id", ids),
    admin.from("notification_prefs").select("user_id, sub_email, sub_push, ntfy_enabled, ntfy_topic").in("user_id", ids),
  ]);
  const prefOf = new Map((prefs ?? []).map((p) => [p.user_id as string, p]));
  const resendKey = process.env.RESEND_API_KEY;
  const from = process.env.FINANCES_FROM_EMAIL || process.env.PURCHASES_FROM_EMAIL || process.env.RECRUITING_FROM_EMAIL || "Platy Pirates <onboarding@resend.dev>";
  const ntfyServer = (process.env.NTFY_SERVER || "https://ntfy.sh").replace(/\/$/, "");
  const base = siteUrl();
  const subLink = (id: string) => `${base}/portal/finances/subscriptions/${id}`;
  const jobs: Promise<unknown>[] = [];
  let sent = 0;
  for (const p of people ?? []) {
    if (p.status !== "active") continue;
    const list = byPerson.get(p.id as string) ?? [];
    if (!list.length) continue;
    const pr = prefOf.get(p.id as string);
    const urgent = list.some((r) => r.stage === 2);
    const title = list.length === 1
      ? `${list[0]!.stage === 2 ? "Due now" : "Renewal coming up"}: ${list[0]!.name}`
      : `${list.length} subscriptions ${urgent ? "need attention" : "renew soon"}`;
    const link = list.length === 1 ? subLink(list[0]!.sub_id) : `${base}/portal/finances/subscriptions`;
    if ((pr ? pr.sub_email !== false : true) && resendKey && p.email) {
      sent++;
      jobs.push(fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from, to: [p.email], subject: title,
          html: `<div style="font-family:system-ui,sans-serif">
            <h2 style="margin:0 0 8px">${esc(title)}</h2>
            <ul style="padding-left:18px">${list.map((r) => `<li><a href="${esc(subLink(r.sub_id))}">${esc(r.name)}</a>: ${esc(line(r).slice(r.name.length + 2))}</li>`).join("")}</ul>
            <p><a href="${esc(link)}">Open Subscriptions &amp; Renewals →</a></p>
            <p style="color:#777;font-size:12px">You get these as the owner of a subscription or because you manage subscriptions in Finances. Turn them off under Finances &gt; Subscriptions &gt; My alerts.</p>
          </div>`,
        }),
      }).then(async (r) => { if (!r.ok) console.error("[subscriptions] Resend failed", r.status, await r.text()); }));
    }
    if (pr?.sub_push !== false && pr?.ntfy_enabled && pr?.ntfy_topic) {
      sent++;
      jobs.push(fetch(ntfyServer, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic: pr.ntfy_topic, title,
          message: list.slice(0, 8).map(line).join("\n") + (list.length > 8 ? `\n+${list.length - 8} more` : ""),
          click: link, tags: ["repeat"], priority: urgent ? 4 : 3,
        }),
      }).then((r) => { if (!r.ok) console.error("[subscriptions] ntfy failed", r.status); }));
    }
  }
  await Promise.allSettled(jobs);
  return sent;
}
