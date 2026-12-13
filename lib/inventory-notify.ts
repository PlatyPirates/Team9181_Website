import "server-only";
import { createAdminClient } from "@/utils/supabase/admin";
import { siteUrl } from "@/lib/calendar/notify";

// Inventory low-stock alerts. Postgres queues a part when it drops to Low / Below / Out
// (inv_alerts); the background job (on the Lead's cron schedule) sends what's queued as ONE digest per person, by email
// (Resend) and phone push (ntfy). Default is once a day; Inventory > Settings can make it every run.
// Members switch them off with notification_prefs.inv_email / inv_push (Inventory home > My alerts).

const DAILY_HOUR = 15; // 3 PM Chicago, before build season practice
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const LEVEL: Record<string, string> = { low: "Low", below: "Below minimum", out: "Out" };

interface Row { code: string; name: string; level: string; available: number; min: number | null; unit: string; to: string[] }

export async function runInventoryAlerts(): Promise<number | "skipped"> {
  const admin = createAdminClient();
  const { data: st, error: stErr } = await admin.from("inv_settings").select("alerts_frequent").maybeSingle();
  if (stErr) return "skipped"; // migration 0038 not run yet
  if (!st?.alerts_frequent) {
    const { data, error } = await admin.rpc("claim_daily_job", { p_job: "inv_low_stock", p_hour: DAILY_HOUR });
    if (error || data !== true) return "skipped";
  }
  const { data: batch, error } = await admin.rpc("inv_alert_batch");
  if (error) { console.error("[inventory] alert batch failed", error.message); return 0; }
  const rows = (batch ?? []) as Row[];
  if (!rows.length) return 0;

  // Group by person: one message each.
  const byPerson = new Map<string, Row[]>();
  for (const r of rows) for (const uid of r.to) byPerson.set(uid, [...(byPerson.get(uid) ?? []), r]);
  const ids = [...byPerson.keys()];
  const [{ data: people }, { data: prefs }] = await Promise.all([
    admin.from("profiles").select("id, email, status").in("id", ids),
    admin.from("notification_prefs").select("user_id, inv_email, inv_push, ntfy_enabled, ntfy_topic").in("user_id", ids),
  ]);
  const prefOf = new Map((prefs ?? []).map((p) => [p.user_id as string, p]));
  const resendKey = process.env.RESEND_API_KEY;
  const from = process.env.INVENTORY_FROM_EMAIL || process.env.TRAINING_FROM_EMAIL || process.env.RECRUITING_FROM_EMAIL || "Platy Pirates <onboarding@resend.dev>";
  const ntfyServer = (process.env.NTFY_SERVER || "https://ntfy.sh").replace(/\/$/, "");
  const base = siteUrl();
  const line = (r: Row) => `${r.name}: ${LEVEL[r.level] ?? r.level}, ${r.available} ${r.unit} left${r.min != null ? ` (min ${r.min})` : ""}`;
  const jobs: Promise<unknown>[] = [];
  let sent = 0;
  for (const p of people ?? []) {
    if (p.status !== "active") continue;
    const list = byPerson.get(p.id as string) ?? [];
    if (!list.length) continue;
    const pr = prefOf.get(p.id as string);
    const title = list.length === 1 ? `Low stock: ${list[0]!.name}` : `${list.length} parts are low`;
    const link = list.length === 1 ? `${base}/portal/inventory/p/${encodeURIComponent(list[0]!.code)}` : `${base}/portal/inventory/parts?low=1`;
    if ((pr ? pr.inv_email !== false : true) && resendKey && p.email) {
      sent++;
      jobs.push(fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from, to: [p.email], subject: title,
          html: `<div style="font-family:system-ui,sans-serif">
            <h2 style="margin:0 0 8px">${esc(title)}</h2>
            <ul style="padding-left:18px">${list.map((r) => `<li><a href="${esc(`${base}/portal/inventory/p/${encodeURIComponent(r.code)}`)}">${esc(r.name)}</a>: ${esc(line(r).slice(r.name.length + 2))}</li>`).join("")}</ul>
            <p><a href="${esc(link)}">Open Inventory →</a></p>
            <p style="color:#777;font-size:12px">You get these for parts you starred and, as an approver, your subteam's parts. Turn them off on the Inventory home page under My alerts.</p>
          </div>`,
        }),
      }).then(async (r) => { if (!r.ok) console.error("[inventory] Resend failed", r.status, await r.text()); }));
    }
    if (pr?.inv_push !== false && pr?.ntfy_enabled && pr?.ntfy_topic) {
      sent++;
      jobs.push(fetch(ntfyServer, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic: pr.ntfy_topic, title, message: list.slice(0, 8).map(line).join("\n") + (list.length > 8 ? `\n+${list.length - 8} more` : ""), click: link, tags: ["package"] }),
      }).then((r) => { if (!r.ok) console.error("[inventory] ntfy failed", r.status); }));
    }
  }
  await Promise.allSettled(jobs);
  return sent;
}
