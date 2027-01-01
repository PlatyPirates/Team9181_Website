import "server-only";
import { createAdminClient } from "@/utils/supabase/admin";
import { siteUrl } from "@/lib/calendar/notify";
import { meetingsBetween, syncMeetingsIfStale } from "@/lib/attendance-server";
import { clock, dayLabel } from "@/lib/attendance";
import { topicFor } from "@/lib/alerts";

// Attendance alerts by email (Resend) and phone push (ntfy), using the same
// notification_prefs row as the other apps. Members switch them off with
// notification_prefs.att_email / att_push (Attendance > My hours). Never throws.
// Only sent when something happens (a fix filed or decided, a forgotten check-out),
// never on a timer, so they cost nothing while nobody does anything.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

interface Alert { title: string; message: string; path: string }

async function deliver(userIds: string[], alert: Alert) {
  try {
    const ids = Array.from(new Set(userIds.filter(Boolean)));
    if (!ids.length) return;
    const admin = createAdminClient();
    const [{ data: people }, { data: prefs }] = await Promise.all([
      admin.from("profiles").select("id, email, status").in("id", ids),
      admin.from("notification_prefs").select("*").in("user_id", ids),
    ]);
    const byId = new Map((prefs ?? []).map((p) => [p.user_id as string, p]));
    const link = `${siteUrl()}${alert.path}`;
    const resendKey = process.env.RESEND_API_KEY;
    const from = process.env.ATTENDANCE_FROM_EMAIL || process.env.RECRUITING_FROM_EMAIL || "Platy Pirates <onboarding@resend.dev>";
    const ntfyServer = (process.env.NTFY_SERVER || "https://ntfy.sh").replace(/\/$/, "");
    const jobs: Promise<unknown>[] = [];
    for (const p of people ?? []) {
      if (p.status !== "active") continue;
      const pr = byId.get(p.id as string);
      if ((pr ? pr.att_email !== false : true) && resendKey && p.email) {
        jobs.push(fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            from, to: [p.email], subject: alert.title,
            html: `<div style="font-family:system-ui,sans-serif">
              <h2 style="margin:0 0 8px">${esc(alert.title)}</h2>
              <p style="margin:0 0 16px;white-space:pre-line">${esc(alert.message)}</p>
              <p><a href="${esc(link)}">Open Attendance →</a></p>
              <p style="color:#777;font-size:12px">Turn these off in Attendance → My hours → Alerts.</p>
            </div>`,
          }),
        }).then(async (r) => { if (!r.ok) console.error("[attendance] Resend failed", r.status, await r.text()); }));
      }
      const topic = topicFor(pr, "attendance");
      if (pr?.att_push !== false && topic) {
        jobs.push(fetch(ntfyServer, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ topic, title: alert.title, message: alert.message, click: link, tags: ["stopwatch"] }),
        }).then((r) => { if (!r.ok) console.error("[attendance] ntfy failed", r.status); }));
      }
    }
    await Promise.allSettled(jobs);
  } catch (e) {
    console.error("[attendance] notify failed", e);
  }
}

async function nameOf(id: string) {
  const { data } = await createAdminClient().from("profiles").select("full_name, username").eq("id", id).maybeSingle();
  return ((data?.full_name as string) || (data?.username as string)) ?? "Someone";
}

/** Everyone who can approve fixes (role defaults + overrides), except the requester. */
async function approvers(except: string): Promise<string[]> {
  const admin = createAdminClient();
  const { data } = await admin.from("profiles").select("id").eq("status", "active").in("role", ["mentor", "lead"]);
  const out: string[] = [];
  for (const p of data ?? []) {
    if (p.id === except) continue;
    const { data: ok } = await admin.rpc("att_can", { want: "approve", uid: p.id });
    if (ok) out.push(p.id as string);
  }
  return out;
}

export async function notifyFixRequested(memberId: string, what: string) {
  const name = await nameOf(memberId);
  await deliver(await approvers(memberId), {
    title: `Time entry from ${name}`,
    message: `${name} asked to ${what}. Approve or decline it in Attendance → Requests.`,
    path: "/portal/attendance/requests",
  });
}

export async function notifyFixDecided(memberId: string, approved: boolean, note: string | null) {
  await deliver([memberId], {
    title: approved ? "Your time fix was approved" : "Your time fix was declined",
    message: approved ? "Your hours are updated." + (note ? `\nNote: ${note}` : "") : `Note: ${note || "(none)"}`,
    path: "/portal/attendance/me",
  });
}

export async function notifyHoursDecided(memberId: string, approved: boolean, note: string | null) {
  await deliver([memberId], {
    title: approved ? "Your tracked hours were approved" : "Your tracked hours were declined",
    message: approved ? "They now count toward your hours." + (note ? `\nNote: ${note}` : "") : `Note: ${note || "(none)"}\nYou can edit your write-up and send it again.`,
    path: "/portal/attendance/me",
  });
}

/**
 * Close sessions still running past the Lead's check-out time (students and adults each have
 * their own, 0120) at the end of the meeting they overlapped, or after the Lead's max hours,
 * and tell each member so they can fix it.
 */
export async function closeForgotten(): Promise<Record<string, unknown>> {
  const admin = createAdminClient();
  const { data, error: dueError } = await admin.rpc("att_close_due");
  if (dueError) return { autocloseError: dueError.message };
  const due = (data ?? []) as { id: string; kind: string; started_at: string }[];
  if (!due.length) return { autoclose: 0 };
  const { data: s } = await admin.from("att_settings").select("meeting_categories").maybeSingle();
  const first = Math.min(...due.map((o) => Date.parse(o.started_at)));
  const meetings = await meetingsBetween(new Date(first - 6 * 3600000).toISOString(), new Date().toISOString(),
    ((s?.meeting_categories as string[] | null) ?? []));
  const ends: Record<string, string> = {};
  for (const o of due) {
    const t = Date.parse(o.started_at);
    const m = meetings.find((x) => Date.parse(x.start) - 3 * 3600000 <= t && Date.parse(x.end) > t);
    if (m) ends[o.id] = m.end;
  }
  const { data: closed, error } = await admin.rpc("att_autoclose", { p_ends: ends });
  if (error) return { autocloseError: error.message };
  for (const c of (closed ?? []) as { o_member: string; o_session: string; o_ended: string }[]) {
    const o = due.find((x) => x.id === c.o_session);
    const tracked = o?.kind === "tracked";
    await deliver([c.o_member], {
      title: tracked ? "Your hours were still being tracked" : "You forgot to check out",
      message: `${o ? `The ${tracked ? "hours" : "check-in"} you started at ${clock(o.started_at)} on ${dayLabel(o.started_at)} ${tracked ? "were" : "was"} still running. ` : ""}We ended ${tracked ? "them" : "it"} at ${clock(c.o_ended)} on ${dayLabel(c.o_ended)}. If that's wrong, change or delete the entry in My hours. Other entries weren't touched.`,
      path: "/portal/attendance/me",
    });
  }
  return { autoclose: (closed ?? []).length };
}

/** Attendance's part of the background job. */
export async function runAttendanceJobs(): Promise<Record<string, unknown>> {
  let synced: unknown = null;
  try { synced = await syncMeetingsIfStale(); } catch (e) { synced = e instanceof Error ? e.message : String(e); }
  return { meetings: synced, ...(await closeForgotten()) };
}
