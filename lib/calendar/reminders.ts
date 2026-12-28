import "server-only";
import { DateTime } from "luxon";
import { createAdminClient } from "@/utils/supabase/admin";
import { expandRows, loadVisibleRows } from "./server";
import { sendCalendarEmail, sendCalendarPush } from "./notify";
import { formatRange } from "./time";
import { CAL_TZ } from "./types";
import { topicFor } from "@/lib/alerts";

// Fallback reminders by email / ntfy for members who don't use Google sync.
// The cron runs every N minutes (Team Calendar > Settings > Background
// schedule; the call says how many, default 30) and sends anything
// starting within the member's lead time (+ that interval), so a reminder can
// arrive up to one interval early but never late (except overnight, when the
// cron is paused: those go out on the first morning run).
// calendar_reminders_sent makes each one go out once.

const DEFAULT_TICK_MIN = 30;
/** All-day events are reminded as if they start at 7 AM Central. */
const ALL_DAY_HOUR = 7;

function remindAt(startIso: string, allDay: boolean): number {
  if (!allDay) return Date.parse(startIso);
  return DateTime.fromISO(startIso, { zone: "utc" }).setZone(CAL_TZ).set({ hour: ALL_DAY_HOUR }).toMillis();
}

const ctDay = (iso: string) => DateTime.fromISO(iso, { zone: "utc" }).setZone(CAL_TZ).toFormat("yyyy-MM-dd");

export async function sendDueReminders(budgetMs = 25_000, tickMinutes = DEFAULT_TICK_MIN): Promise<{ sent: number }> {
  const TICK_MS = Math.min(Math.max(tickMinutes || DEFAULT_TICK_MIN, 5), 180) * 60 * 1000;
  const deadline = Date.now() + budgetMs;
  const admin = createAdminClient();
  let sent = 0;
  const { data: prefs } = await admin
    .from("notification_prefs")
    .select("*")
    .eq("cal_reminders", true);
  if (!prefs?.length) return { sent };
  const ids = prefs.map((p) => p.user_id as string);
  const { data: people } = await admin.from("profiles").select("id, email, status").in("id", ids);
  const personBy = new Map((people ?? []).map((p) => [p.id as string, p]));
  const now = Date.now();

  // A few members at a time: the waiting overlaps (shorter run, less billed
  // memory time); the CPU work is the same.
  const one = async (pref: (typeof prefs)[number]) => {
    const person = personBy.get(pref.user_id as string);
    if (!person || person.status !== "active") return;
    const lead = Number(pref.cal_reminder_minutes) * 60000 || 3600000;
    const email = pref.cal_reminder_email ? (person.email as string | null) : null;
    const topic = pref.cal_reminder_ntfy ? topicFor(pref, "reminders") : null;
    if (!email && !topic) return;
    try {
      // Look a day further back than "now" so all-day events (reminded at
      // 7 AM, but starting at midnight) are included.
      const start = new Date(now - 86400000).toISOString();
      const end = new Date(now + lead + TICK_MS).toISOString();
      const rows = await loadVisibleRows(pref.user_id as string, start, end);
      if (!rows.length) return;
      const occs = (await expandRows(admin, rows, start, end)).filter(({ occ }) => {
        const at = remindAt(occ.start, occ.allDay);
        return at >= now && at - lead < now + TICK_MS;
      });
      if (!occs.length) return;
      // No reminder for what they said they can't make, or for days they're out.
      const { data: notices } = await admin
        .from("att_away")
        .select("event_id, occurrence_start, date_from, date_to")
        .eq("member_id", pref.user_id)
        .eq("kind", "away")
        .or(`event_id.in.(${[...new Set(occs.map((o) => o.row.id))].join(",")}),date_to.gte.${ctDay(start)}`);
      const { data: answers } = await admin.from("calendar_rsvps").select("event_id, occurrence")
        .eq("user_id", pref.user_id).eq("response", "yes").in("event_id", [...new Set(occs.map((o) => o.row.id))]);
      const coming = new Set((answers ?? []).map((r) => `${r.event_id}|${r.occurrence}`));
      const isOut = (row: { id: string; rrule: string | null }, occ: { occurrence: string; start: string; end: string }) => (notices ?? []).some((n) =>
        n.event_id
          ? n.event_id === row.id && (!row.rrule || Date.parse(n.occurrence_start as string) === Date.parse(occ.occurrence))
          : !coming.has(`${row.id}|${occ.occurrence}`) && n.date_from! <= ctDay(occ.start) && n.date_to! >= ctDay(new Date(Date.parse(occ.end) - 1).toISOString()));

      for (const { row, occ } of occs) {
        if (isOut(row, occ)) continue;
        // Claim first: only the run that inserts the row sends.
        const { data: claimed } = await admin
          .from("calendar_reminders_sent")
          .upsert(
            { user_id: pref.user_id, event_id: row.id, occurrence: occ.occurrence },
            { onConflict: "user_id,event_id,occurrence", ignoreDuplicates: true },
          )
          .select("event_id");
        if (!claimed?.length) continue;
        const alert = {
          title: `Reminder: ${occ.title}`,
          message: [formatRange(occ.start, occ.end, occ.allDay), occ.location].filter(Boolean).join("\n"),
          path: "/portal/calendar",
        };
        const jobs: Promise<boolean>[] = [];
        if (email) jobs.push(sendCalendarEmail(email, alert, "Change or turn off reminders under Team Calendar → Settings."));
        if (topic) jobs.push(sendCalendarPush(topic, alert, ["calendar", "alarm_clock"]));
        await Promise.allSettled(jobs);
        sent++;
      }
    } catch (e) {
      console.error("[calendar] reminders failed for", pref.user_id, e);
    }
  };
  for (let i = 0; i < prefs.length; i += 4) {
    if (Date.now() > deadline) break;
    await Promise.allSettled(prefs.slice(i, i + 4).map(one));
  }

  // Housekeeping: forget reminders older than 60 days.
  await admin.from("calendar_reminders_sent").delete().lt("sent_at", new Date(now - 60 * 86400000).toISOString());
  return { sent };
}
