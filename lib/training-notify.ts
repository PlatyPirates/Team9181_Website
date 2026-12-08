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

/** Linked parents who opted in to training copies (notification_prefs.trn_parent). */
async function parentsOf(studentIds: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!studentIds.length) return out;
  const admin = createAdminClient();
  const { data: links } = await admin.from("guardian_links").select("parent_id, student_id").in("student_id", studentIds);
  const parentIds = Array.from(new Set((links ?? []).map((l) => l.parent_id as string)));
  if (!parentIds.length) return out;
  const { data: prefs } = await admin.from("notification_prefs").select("user_id").in("user_id", parentIds).eq("trn_parent", true);
  const yes = new Set((prefs ?? []).map((p) => p.user_id as string));
  for (const l of links ?? []) {
    if (!yes.has(l.parent_id as string)) continue;
    out.set(l.parent_id as string, [...(out.get(l.parent_id as string) ?? []), l.student_id as string]);
  }
  return out;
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
    // Copies to parents who asked for them (one email per parent).
    const parents = await parentsOf(list);
    if (parents.size) {
      const { data: kids } = await admin.from("profiles").select("id, full_name, username").in("id", Array.from(new Set(Array.from(parents.values()).flat())));
      const kidName = new Map((kids ?? []).map((k) => [k.id as string, ((k.full_name as string) || (k.username as string))]));
      await Promise.allSettled(Array.from(parents.entries()).map(([parent, studs]) => deliver([parent], {
        title: `${studs.map((x) => kidName.get(x) ?? "Your student").join(" and ")} got new training: ${t.title}`,
        message: [due && `Due ${due}.`, a.note && String(a.note)].filter(Boolean).join("\n") || t.title,
        path: "/portal/training/progress",
      }, { push: false })));
    }
  } catch (e) {
    console.error("[training] notifyAssigned failed", e);
  }
}

const DAILY_HOUR = 16; // 4 PM Chicago: once-a-day training jobs run on the first cron call after this.

function chicagoHour() {
  return Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: "America/Chicago" }).format(new Date()));
}

/** True once per Chicago day (first call after DAILY_HOUR). If migration 0028 isn't run yet, true (old behavior). */
async function claimDaily(job: string): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc("claim_daily_job", { p_job: job, p_hour: DAILY_HOUR });
  if (error) return true;
  return data === true;
}

/**
 * Training's share of the 10-minute cron. By default each job runs once a day
 * (first run after 4 PM Chicago). Training > Settings has a "check more often"
 * switch per job: badge alerts every run, due alerts every run from 4 to 9 PM.
 */
export async function runTrainingJobs(): Promise<{ due: number | "skipped"; badges: number | "skipped" }> {
  const admin = createAdminClient();
  const { data: st } = await admin.from("trn_settings").select("badge_alerts_frequent, due_alerts_frequent").maybeSingle();
  const hour = chicagoHour();
  const inWindow = hour >= DAILY_HOUR && hour < 21;
  const runDue = inWindow && (st?.due_alerts_frequent ? true : await claimDaily("trn_due_alerts"));
  const runBadges = st?.badge_alerts_frequent ? true : await claimDaily("trn_badge_alerts");
  return {
    due: runDue ? await sendDueNotices() : "skipped",
    badges: runBadges ? await sendBadgeNotices() : "skipped",
  };
}

/** Due-soon and overdue reminders plus the assigner digest. Called by runTrainingJobs inside the afternoon window. */
export async function sendDueNotices(): Promise<number> {
  try {
    const admin = createAdminClient();
    await sendAssignerDigests().catch((e) => console.error("[training] digests failed", e));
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

/** Badge alerts (new awards and renewals) to the member and opted-in parents. Called by runTrainingJobs. */
export async function sendBadgeNotices(): Promise<number> {
  try {
    const admin = createAdminClient();
    const { data } = await admin.rpc("trn_take_badge_notices");
    const rows = (data ?? []) as { member_id: string; badge_id: string; name: string; expires_at: string | null }[];
    if (!rows.length) return 0;
    const parents = await parentsOf(Array.from(new Set(rows.map((r) => r.member_id))));
    const valid = (r: { expires_at: string | null }) =>
      r.expires_at ? `Valid until ${new Date(r.expires_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" })}.` : "";
    await Promise.allSettled(rows.map(async (r) => {
      await deliver([r.member_id], { title: `Badge earned: ${r.name} 🎉`, message: ["Nice work!", valid(r)].filter(Boolean).join(" "), path: "/portal/training" });
      const ps = Array.from(parents.entries()).filter(([, kids]) => kids.includes(r.member_id)).map(([p]) => p);
      if (ps.length) {
        const who = await nameOf(r.member_id);
        await deliver(ps, { title: `${who} earned the ${r.name} badge`, message: valid(r) || r.name, path: "/portal/training/progress" }, { push: false });
      }
    }));
    return rows.length;
  } catch (e) {
    console.error("[training] sendBadgeNotices failed", e);
    return 0;
  }
}

/** One overdue digest a day for people who assigned training (afternoon window, from the cron). */
async function sendAssignerDigests() {
  const admin = createAdminClient();
  const { data } = await admin.rpc("trn_take_assigner_digests");
  const rows = (data ?? []) as { assigner: string; assignment_id: string; overdue: number }[];
  if (!rows.length) return 0;
  const { data: as } = await admin.from("trn_assignments").select("id, module_id, track_id").in("id", Array.from(new Set(rows.map((r) => r.assignment_id))));
  const title = new Map<string, string>();
  for (const a of as ?? []) title.set(a.id as string, (await targetOf(a as { module_id: string | null; track_id: string | null }))?.title ?? "Training");
  const by = new Map<string, typeof rows>();
  for (const r of rows) by.set(r.assigner, [...(by.get(r.assigner) ?? []), r]);
  await Promise.allSettled(Array.from(by.entries()).map(([assigner, list]) => {
    const total = list.reduce((n, r) => n + r.overdue, 0);
    return deliver([assigner], {
      title: `Training overdue: ${total} ${total === 1 ? "person" : "people"}`,
      message: list.map((r) => `${title.get(r.assignment_id)}: ${r.overdue} overdue`).join("\n"),
      path: "/portal/training/assign",
    }, { push: false });
  }));
  return by.size;
}

/** An author published a change and ticked "Tell people who finished it". */
export async function notifyUpdated(moduleId: string, note: string) {
  try {
    const admin = createAdminClient();
    const [m, { data }] = await Promise.all([moduleOf(moduleId), admin.rpc("trn_finishers", { mod: moduleId })]);
    if (!m) return;
    await deliver(ids(data, "trn_finishers"), {
      title: `Updated: ${m.title}`,
      message: note ? `What changed: ${note}` : "A module you finished has new content. Have a look at what's new.",
      path: `/portal/training/m/${m.slug}`,
    });
  } catch (e) {
    console.error("[training] notifyUpdated failed", e);
  }
}
