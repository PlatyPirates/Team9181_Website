import "server-only";
import { createAdminClient } from "@/utils/supabase/admin";
import { siteUrl } from "@/lib/calendar/notify";

// Training alerts by email (Resend) and phone push (ntfy), using the same
// notification_prefs row as the other apps. Members switch them off with
// notification_prefs.trn_email / trn_push (Training home > My alerts). Never throws.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

interface Alert { title: string; message: string; path: string }

async function deliver(userIds: string[], alert: Alert, opts: { email?: boolean; push?: boolean } = {}) {
  const ids = Array.from(new Set(userIds.filter(Boolean)));
  if (!ids.length) return;
  const admin = createAdminClient();
  const [{ data: people }, { data: prefs }] = await Promise.all([
    admin.from("profiles").select("id, email, status").in("id", ids),
    admin.from("notification_prefs").select("user_id, trn_email, trn_push, ntfy_enabled, ntfy_topic").in("user_id", ids),
  ]);
  const byId = new Map((prefs ?? []).map((p) => [p.user_id as string, p]));
  const link = `${siteUrl()}${alert.path}`;
  const jobs: Promise<unknown>[] = [];
  const resendKey = process.env.RESEND_API_KEY;
  const from = process.env.TRAINING_FROM_EMAIL || process.env.RECRUITING_FROM_EMAIL || "Platy Pirates <onboarding@resend.dev>";
  const ntfyServer = (process.env.NTFY_SERVER || "https://ntfy.sh").replace(/\/$/, "");
  for (const p of people ?? []) {
    if (p.status !== "active") continue;
    const pr = byId.get(p.id as string);
    const wantsEmail = opts.email !== false && (pr ? pr.trn_email !== false : true);
    const wantsPush = opts.push !== false && pr?.trn_push !== false && pr?.ntfy_enabled && pr?.ntfy_topic;
    if (wantsEmail && resendKey && p.email) {
      jobs.push(fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from, to: [p.email], subject: alert.title,
          html: `<div style="font-family:system-ui,sans-serif">
            <h2 style="margin:0 0 8px">${esc(alert.title)}</h2>
            <p style="margin:0 0 16px;white-space:pre-line">${esc(alert.message)}</p>
            <p><a href="${esc(link)}">Open it in Training →</a></p>
            <p style="color:#777;font-size:12px">Turn these off on the Training home page under My alerts.</p>
          </div>`,
        }),
      }).then(async (r) => { if (!r.ok) console.error("[training] Resend failed", r.status, await r.text()); }));
    }
    if (wantsPush) {
      jobs.push(fetch(ntfyServer, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic: pr!.ntfy_topic, title: alert.title, message: alert.message, click: link, tags: ["mortar_board"] }),
      }).then((r) => { if (!r.ok) console.error("[training] ntfy failed", r.status); }));
    }
  }
  await Promise.allSettled(jobs);
}

const ids = (data: unknown, key: string) =>
  ((data ?? []) as unknown[]).map((x) => (typeof x === "string" ? x : (x as Record<string, string>)[key])).filter(Boolean) as string[];

async function nameOf(id: string) {
  const { data } = await createAdminClient().from("profiles").select("full_name, username").eq("id", id).maybeSingle();
  return ((data?.full_name as string) || (data?.username as string)) ?? "Someone";
}

async function moduleOf(id: string) {
  const { data } = await createAdminClient().from("trn_modules").select("title, slug").eq("id", id).maybeSingle();
  return data as { title: string; slug: string } | null;
}

/** A learner asked for sign-off on a hands-on task: push to the people who can sign it off. */
export async function notifyClaim(learner: string, moduleId: string) {
  try {
    const admin = createAdminClient();
    const [m, who, { data }] = await Promise.all([moduleOf(moduleId), nameOf(learner), admin.rpc("trn_signoff_people", { learner, mod: moduleId })]);
    if (!m) return;
    await deliver(ids(data, "trn_signoff_people"), {
      title: `Sign-off requested: ${who}`,
      message: `${who} finished a hands-on task in ${m.title}.`,
      path: "/portal/training/signoff",
    }, { email: false });
  } catch (e) {
    console.error("[training] notifyClaim failed", e);
  }
}

/** Tell the learner a task was signed off or sent back. */
export async function notifyDecision(learner: string, moduleId: string, approved: boolean, note: string | null, status: string | null) {
  try {
    const m = await moduleOf(moduleId);
    if (!m) return;
    await deliver([learner], {
      title: approved ? (status === "completed" ? `Completed: ${m.title}` : `Signed off: a task in ${m.title}`) : `Try again: a task in ${m.title}`,
      message: [approved ? "A mentor signed off your hands-on task." : "A mentor sent your hands-on task back.", note && `Note: ${note}`].filter(Boolean).join("\n"),
      path: `/portal/training/m/${m.slug}`,
    }, { email: !approved || status === "completed" });
  } catch (e) {
    console.error("[training] notifyDecision failed", e);
  }
}

/** A writer asked for review: tell people who can publish in the module's areas. */
export async function notifyReview(moduleId: string, by: string, note: string) {
  try {
    const admin = createAdminClient();
    const [m, who, { data }] = await Promise.all([moduleOf(moduleId), nameOf(by), admin.rpc("trn_publishers", { mod: moduleId })]);
    if (!m) return;
    await deliver(ids(data, "trn_publishers").filter((x) => x !== by), {
      title: `Review requested: ${m.title}`,
      message: [`${who} asked for a review before publishing.`, note && `Note: ${note}`].filter(Boolean).join("\n"),
      path: `/portal/training/edit/${moduleId}`,
    });
  } catch (e) {
    console.error("[training] notifyReview failed", e);
  }
}

async function targetOf(a: { module_id: string | null; track_id: string | null }) {
  const admin = createAdminClient();
  if (a.module_id) {
    const m = await moduleOf(a.module_id);
    return m ? { title: m.title, path: `/portal/training/m/${m.slug}` } : null;
  }
  const { data } = await admin.from("trn_tracks").select("title, slug").eq("id", a.track_id!).maybeSingle();
  return data ? { title: data.title as string, path: `/portal/training/t/${data.slug as string}` } : null;
}

const dueText = (d: string | null) =>
  d ? new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : null;

/** New assignment: tell everyone it applies to. */
export async function notifyAssigned(assignmentId: string) {
  try {
    const admin = createAdminClient();
    const { data: a } = await admin.from("trn_assignments").select("module_id, track_id, priority, due_on, note, assigned_by").eq("id", assignmentId).maybeSingle();
    if (!a) return;
    const [t, who, { data: people }] = await Promise.all([
      targetOf(a as { module_id: string | null; track_id: string | null }),
      nameOf(a.assigned_by as string),
      admin.rpc("trn_assignees", { p_assignment: assignmentId }),
    ]);
    if (!t) return;
    const list = ((people ?? []) as { member_id: string }[]).map((x) => x.member_id).filter((x) => x !== a.assigned_by);
    const due = dueText(a.due_on as string | null);
    await deliver(list, {
      title: `${a.priority === "required" ? "Assigned" : "Recommended"}: ${t.title}`,
      message: [`From ${who}.`, due && `Due ${due}.`, a.note && String(a.note)].filter(Boolean).join("\n"),
      path: t.path,
    });
  } catch (e) {
    console.error("[training] notifyAssigned failed", e);
  }
}

/** Due-soon and overdue reminders. Called from the 10-minute cron; sends once a day in the afternoon (Chicago). */
export async function sendDueNotices(): Promise<number> {
  try {
    const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: "America/Chicago" }).format(new Date()));
    if (hour < 16 || hour >= 21) return 0;
    const admin = createAdminClient();
    const { data } = await admin.rpc("trn_take_due_notices");
    const rows = (data ?? []) as { member_id: string; assignment_id: string; kind: "due_soon" | "overdue"; due_on: string }[];
    if (!rows.length) return 0;
    const { data: as } = await admin.from("trn_assignments").select("id, module_id, track_id").in("id", Array.from(new Set(rows.map((r) => r.assignment_id))));
    const targets = new Map<string, { title: string; path: string } | null>();
    for (const a of as ?? []) targets.set(a.id as string, await targetOf(a as { module_id: string | null; track_id: string | null }));
    await Promise.allSettled(rows.map((r) => {
      const t = targets.get(r.assignment_id);
      if (!t) return Promise.resolve();
      return deliver([r.member_id], {
        title: r.kind === "overdue" ? `Overdue: ${t.title}` : `Due ${dueText(r.due_on)}: ${t.title}`,
        message: r.kind === "overdue" ? `This training was due ${dueText(r.due_on)}.` : "Finish it before it's due.",
        path: t.path,
      });
    }));
    return rows.length;
  } catch (e) {
    console.error("[training] sendDueNotices failed", e);
    return 0;
  }
}
