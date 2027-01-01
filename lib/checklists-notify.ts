import "server-only";
import { createAdminClient } from "@/utils/supabase/admin";
import { siteUrl } from "@/lib/calendar/notify";
import { EVENT_COLS, expandRows } from "@/lib/calendar/server";
import type { CalendarEventRow } from "@/lib/calendar/types";
import { BASE, listHref } from "@/lib/checklists";
import { topicFor } from "@/lib/alerts";
import { DateTime } from "luxon";

// Checklists' alerts and its part of the background job. Postgres queues them (chk_alerts) already limited to
// who should hear; this sends what's queued by email (Resend) and phone push (ntfy), one message per person.
// Members switch them off with notification_prefs.chk_email / chk_push (Settings > My Notifications).

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
interface Row { to: string; kind: string; title: string; message: string | null; list: string | null; item: string | null }

/** Starts today's repeating lists, queues reminders, then sends everything. */
export async function runChecklistJobs(): Promise<{ started: number; sent: number } | "skipped"> {
  const admin = createAdminClient();
  const { data: reps, error } = await admin.rpc("chk_repeats");
  if (error) return "skipped"; // migration 0124 not run yet
  let started = 0;
  const list = (reps ?? []) as { template: string; cal: string }[];
  if (list.length) {
    const day = DateTime.now().setZone("America/Chicago").startOf("day");
    const { data: rows } = await admin.from("calendar_events").select(EVENT_COLS).in("id", [...new Set(list.map((r) => r.cal))]);
    const from = day.toUTC().toISO()!, to = day.plus({ days: 1 }).toUTC().toISO()!;
    const occs = (await expandRows(admin, (rows ?? []) as unknown as CalendarEventRow[], from, to)).filter((o) => o.occ.start >= from && o.occ.start < to && Date.parse(o.occ.end) > Date.now());
    for (const r of list) for (const { row, occ } of occs) {
      if (row.id !== r.cal) continue;
      const { data, error: e } = await admin.rpc("chk_start_auto", { p_template: r.template, p_occ: occ.occurrence, p_start: occ.start, p_end: occ.end });
      if (e) console.error("[checklists] a repeating list didn't start", e.message); else if (data) started++;
    }
  }
  const { error: late } = await admin.rpc("chk_remind");
  if (late) console.error("[checklists] reminders failed", late.message);
  return { started, sent: await sendChecklistAlerts() };
}

/** Sends everything queued: one message per person. */
export async function sendChecklistAlerts(): Promise<number> {
  const admin = createAdminClient();
  const { data: batch, error } = await admin.rpc("chk_alert_batch");
  if (error) { console.error("[checklists] alert batch failed", error.message); return 0; }
  const byPerson = new Map<string, Row[]>();
  for (const r of (batch ?? []) as Row[]) byPerson.set(r.to, [...(byPerson.get(r.to) ?? []), r]);
  const ids = [...byPerson.keys()];
  if (!ids.length) return 0;
  const [{ data: people }, { data: prefs }] = await Promise.all([
    admin.from("profiles").select("id, email, status").in("id", ids), admin.from("notification_prefs").select("*").in("user_id", ids),
  ]);
  const prefOf = new Map((prefs ?? []).map((p) => [p.user_id as string, p]));
  const resendKey = process.env.RESEND_API_KEY;
  const from = process.env.TASKS_FROM_EMAIL || process.env.TRAINING_FROM_EMAIL || process.env.RECRUITING_FROM_EMAIL || "Platy Pirates <onboarding@resend.dev>";
  const ntfyServer = (process.env.NTFY_SERVER || "https://ntfy.sh").replace(/\/$/, "");
  const base = siteUrl();
  const href = (r: Row) => `${base}${r.list ? listHref(r.list, r.item ?? undefined) : BASE}`;
  const jobs: Promise<unknown>[] = [];
  let sent = 0;
  for (const p of people ?? []) {
    if (p.status !== "active") continue;
    const list = byPerson.get(p.id as string) ?? [], pr = prefOf.get(p.id as string);
    const title = list.length === 1 ? list[0]!.title : `${list.length} checklist updates`;
    const link = list.length === 1 || new Set(list.map((r) => r.list)).size === 1 ? (list.length === 1 ? href(list[0]!) : href({ ...list[0]!, item: null })) : `${base}${BASE}/mine`;
    if (pr?.chk_email !== false && resendKey && p.email) {
      sent++;
      jobs.push(fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from, to: [p.email], subject: title,
          html: `<div style="font-family:system-ui,sans-serif">
            ${list.map((r) => `<h2 style="margin:0 0 4px;font-size:18px"><a href="${esc(href(r))}">${esc(r.title)}</a></h2><p style="margin:0 0 16px;white-space:pre-wrap">${esc(r.message ?? "")}</p>`).join("")}
            <p style="color:#777;font-size:12px">Turn these off in Settings, under My Notifications.</p>
          </div>`,
        }),
      }).then(async (r) => { if (!r.ok) console.error("[checklists] Resend failed", r.status, await r.text()); }));
    }
    const topic = topicFor(pr, "checklists");
    if (pr?.chk_push !== false && topic) {
      sent++;
      jobs.push(fetch(ntfyServer, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic, title, click: link, tags: ["clipboard"], message: list.length === 1 ? list[0]!.message || "Open the list" : list.slice(0, 8).map((r) => r.title).join("\n") + (list.length > 8 ? `\n+${list.length - 8} more` : "") }),
      }).then((r) => { if (!r.ok) console.error("[checklists] ntfy failed", r.status); }));
    }
  }
  await Promise.allSettled(jobs);
  return sent;
}
