import "server-only";
import { createAdminClient } from "@/utils/supabase/admin";
import { siteUrl } from "@/lib/calendar/notify";
import { atLabel, whenLabel } from "@/lib/events";
import { syncDueDocs } from "@/lib/events-prep";

// Team Events alerts by email (Resend) and phone push (ntfy), from the same
// notification_prefs row as the other apps. Members switch them off with
// notification_prefs.evt_email / evt_push (Team Events → My events). Never throws.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface EvtAlert { title: string; message: string; path: string }

export async function notifyEvt(userIds: (string | null | undefined)[], alert: EvtAlert) {
  try {
    const ids = Array.from(new Set(userIds.filter(Boolean) as string[]));
    if (!ids.length) return;
    const admin = createAdminClient();
    const [{ data: people }, { data: prefs }] = await Promise.all([
      admin.from("profiles").select("id, email, status").in("id", ids),
      admin.from("notification_prefs").select("user_id, evt_email, evt_push, ntfy_enabled, ntfy_topic").in("user_id", ids),
    ]);
    const byId = new Map((prefs ?? []).map((p) => [p.user_id as string, p]));
    const link = `${siteUrl()}${alert.path}`;
    const resendKey = process.env.RESEND_API_KEY;
    const from = process.env.EVENTS_FROM_EMAIL || process.env.RECRUITING_FROM_EMAIL || "Platy Pirates <onboarding@resend.dev>";
    const ntfyServer = (process.env.NTFY_SERVER || "https://ntfy.sh").replace(/\/$/, "");
    const jobs: Promise<unknown>[] = [];
    for (const p of people ?? []) {
      if (p.status !== "active") continue;
      const pr = byId.get(p.id as string);
      if ((pr ? pr.evt_email !== false : true) && resendKey && p.email) {
        jobs.push(fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            from, to: [p.email], subject: alert.title,
            html: `<div style="font-family:system-ui,sans-serif">
              <h2 style="margin:0 0 8px">${esc(alert.title)}</h2>
              <p style="margin:0 0 16px;white-space:pre-line">${esc(alert.message)}</p>
              <p><a href="${esc(link)}">Open Team Events →</a></p>
              <p style="color:#777;font-size:12px">Turn these off in Team Events → My events → Alerts.</p>
            </div>`,
          }),
        }).then(async (r) => { if (!r.ok) console.error("[events] Resend failed", r.status, await r.text()); }));
      }
      if (pr?.evt_push !== false && pr?.ntfy_enabled && pr?.ntfy_topic) {
        jobs.push(fetch(ntfyServer, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ topic: pr.ntfy_topic, title: alert.title, message: alert.message, click: link, tags: ["tada"] }),
        }).then((r) => { if (!r.ok) console.error("[events] ntfy failed", r.status); }));
      }
    }
    await Promise.allSettled(jobs);
  } catch (e) {
    console.error("[events] notify failed", e);
  }
}

export async function organizersOf(eventId: string): Promise<string[]> {
  const { data } = await createAdminClient().from("evt_organizers").select("member_id").eq("event_id", eventId);
  return (data ?? []).map((r) => r.member_id as string);
}

export async function parentsOf(studentId: string): Promise<string[]> {
  const { data } = await createAdminClient().from("guardian_links").select("parent_id").eq("student_id", studentId);
  return (data ?? []).map((r) => r.parent_id as string);
}

/** Everyone holding a Team Events permission (active members), via the SQL check. */
export async function withEvtPerm(perm: string): Promise<string[]> {
  const admin = createAdminClient();
  const { data } = await admin.from("profiles").select("id").eq("status", "active").in("role", ["lead", "mentor", "student"]);
  const out: string[] = [];
  await Promise.all((data ?? []).map(async (p) => {
    const { data: ok } = await admin.rpc("evt_can", { want: perm, uid: p.id });
    if (ok === true) out.push(p.id as string);
  }));
  return out;
}

/** Signed-up people (going) for an event, with their parents. */
export async function crewOf(eventId: string, withParents = false): Promise<string[]> {
  const admin = createAdminClient();
  const { data } = await admin.from("evt_signups").select("member_id").eq("event_id", eventId).in("status", ["going", "waitlist"]);
  const ids = Array.from(new Set((data ?? []).map((r) => r.member_id as string)));
  if (!withParents || !ids.length) return ids;
  const { data: g } = await admin.from("guardian_links").select("parent_id").in("student_id", ids);
  return Array.from(new Set([...ids, ...(g ?? []).map((r) => r.parent_id as string)]));
}

/**
 * Timed alerts, run by the background job: reminders the day before and about
 * 2 hours before, wrap-up nudges to organizers, short-shift warnings.
 * Each is sent once (stamped on the row).
 */
export async function runEventJobs(): Promise<Record<string, number>> {
  const admin = createAdminClient();
  const now = Date.now();
  const iso = (ms: number) => new Date(ms).toISOString();
  const { data: s } = await admin.from("evt_settings").select("*").maybeSingle();
  const shortDays = Number(s?.short_shift_days ?? 3);
  const wrapDays = Number(s?.wrapup_reminder_days ?? 2);
  const out = { day: 0, soon: 0, wrapups: 0, short: 0, orders: 0, prep_shared: 0 };

  // Upcoming events (next 26 hours) for reminders.
  const { data: soonEvents } = await admin.from("evt_events").select("id, title, location, starts_at, ends_at, all_day")
    .in("status", ["open", "closed"]).gt("starts_at", iso(now)).lte("starts_at", iso(now + 26 * 3600_000));
  for (const ev of soonEvents ?? []) {
    const startMs = Date.parse(ev.starts_at as string);
    const which = startMs - now <= 150 * 60_000 ? "soon" : startMs - now >= 3 * 3600_000 ? "day" : null;
    if (!which) continue;
    const col = which === "day" ? "remind_day_at" : "remind_soon_at";
    const { data: su } = await admin.from("evt_signups").select("id, member_id").eq("event_id", ev.id).eq("status", "going").is(col, null);
    if (!su?.length) continue;
    await admin.from("evt_signups").update({ [col]: iso(now) }).in("id", su.map((x) => x.id as string));
    await notifyEvt(Array.from(new Set(su.map((x) => x.member_id as string))), {
      title: which === "day" ? `Tomorrow: ${ev.title}` : `Soon: ${ev.title}`,
      message: `${whenLabel(ev.starts_at as string, ev.ends_at as string, !!ev.all_day)}${ev.location ? `\n${ev.location}` : ""}\nYou're on the crew list. Can't make it? Drop your spot so someone on the waitlist can go.`,
      path: `/portal/events/${ev.id}`,
    });
    out[which] += su.length;
  }

  // Wrap-up nudges.
  const { data: ended } = await admin.from("evt_events").select("id, title").in("status", ["open", "closed"])
    .lt("ends_at", iso(now - wrapDays * 86400_000)).is("wrapup_reminded_at", null).limit(50);
  for (const ev of ended ?? []) {
    await admin.from("evt_events").update({ wrapup_reminded_at: iso(now) }).eq("id", ev.id);
    await notifyEvt(await organizersOf(ev.id as string), {
      title: `Wrap up ${ev.title}`,
      message: "Mark the crew list Done so everyone's hours count, and add people reached and a line about how it went.",
      path: `/portal/events/${ev.id}/wrapup`,
    });
    out.wrapups++;
  }

  // Short shifts.
  if (shortDays > 0) {
    const { data: shifts } = await admin.from("evt_shifts").select("id, event_id, label, min_needed, starts_at")
      .not("min_needed", "is", null).is("short_alerted_at", null).gt("starts_at", iso(now)).lte("starts_at", iso(now + shortDays * 86400_000)).limit(100);
    for (const sh of shifts ?? []) {
      const { data: ev } = await admin.from("evt_events").select("id, title, status").eq("id", sh.event_id).maybeSingle();
      if (!ev || ev.status !== "open") continue;
      const { count } = await admin.from("evt_signups").select("id", { count: "exact", head: true }).eq("shift_id", sh.id).eq("kind", "member").eq("status", "going");
      if ((count ?? 0) >= Number(sh.min_needed)) continue;
      await admin.from("evt_shifts").update({ short_alerted_at: iso(now) }).eq("id", sh.id);
      await notifyEvt(await organizersOf(ev.id as string), {
        title: `Short on crew: ${ev.title}`,
        message: `${sh.label} has ${count ?? 0} of the ${sh.min_needed} people it needs.`,
        path: `/portal/events/${ev.id}`,
      });
      out.short++;
    }
  }
  // Food orders that opened on schedule: tell everyone going (once per opening time).
  const { data: opened } = await admin.from("evt_slots").select("id, event_id, label, orders_close_at")
    .eq("take_orders", true).is("orders_notified_at", null).lte("orders_open_at", iso(now)).limit(50);
  for (const sl of opened ?? []) {
    await admin.from("evt_slots").update({ orders_notified_at: iso(now) }).eq("id", sl.id);
    if (sl.orders_close_at && Date.parse(sl.orders_close_at as string) <= now) continue;
    const { data: ev } = await admin.from("evt_events").select("id, title, status").eq("id", sl.event_id).maybeSingle();
    if (!ev || !["open", "closed"].includes(ev.status as string)) continue;
    await notifyEvt(await crewOf(ev.id as string), {
      title: `Orders open: ${ev.title}`,
      message: `Put in your order for "${sl.label}"${sl.orders_close_at ? ` by ${atLabel(sl.orders_close_at as string)}` : ""}.`,
      path: `/portal/events/${ev.id}#lists`,
    });
    out.orders++;
  }

  // Prep docs whose audience changed: update who has them in Drive.
  out.prep_shared = await syncDueDocs().catch(() => 0);
  return out;
}
