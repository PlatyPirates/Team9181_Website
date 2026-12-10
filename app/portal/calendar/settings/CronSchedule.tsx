import { DateTime } from "luxon";
import { saveCronScheduleForm } from "../actions";
import { btnGhost, card, hintBox, inputBase, labelCls, muted } from "../styles";
import { CAL_TZ } from "@/lib/calendar/types";
import ManualRun from "./ManualRun";

export interface CronScheduleRow {
  every_minutes: number;
  start_hour: number;
  end_hour: number;
  last_call_at: string | null;
  last_manual_at: string | null;
}

export const EVERY_CHOICES = [10, 15, 20, 30, 60, 120, 0] as const;

function hourLabel(h: number) {
  if (h === 0 || h === 24) return "12 AM (midnight)";
  if (h === 12) return "12 PM (noon)";
  return h < 12 ? `${h} AM` : `${h - 12} PM`;
}

/** Calls a day for a schedule (window runs + the nightly run if it falls outside). */
export function callsPerDay(s: Pick<CronScheduleRow, "every_minutes" | "start_hour" | "end_hour">) {
  if (!s.every_minutes) return 1;
  const hours = s.start_hour < s.end_hour ? s.end_hour - s.start_hour : 24 - s.start_hour + s.end_hour;
  const in23 = s.start_hour < s.end_hour ? 23 >= s.start_hour && 23 < s.end_hour : 23 >= s.start_hour || 23 < s.end_hour;
  return Math.round((hours * 60) / s.every_minutes) + (in23 ? 0 : 1);
}

/** Lead-only card on Team Calendar > Settings. `row` is null until migration 0033 is run. */
export default function CronSchedule({ row }: { row: CronScheduleRow | null }) {
  return (
    <section id="schedule" className={`${card} p-5 lg:col-span-2`}>
      <h2 className="font-display text-xl font-extrabold text-[color:var(--p-text)]">Background schedule</h2>
      <p className={`mt-2 max-w-3xl text-sm ${muted}`}>
        How often the website runs its background job: calendar reminders, pushing changes to members&apos; Google calendars,
        Training alerts and Attendance&apos;s nightly auto-check-out. Every run uses some of the website&apos;s monthly server time,
        so fewer runs leave more room for everyone using the portal. One run always happens after 11 PM for Attendance.
      </p>
      {!row ? (
        <p className={`mt-4 ${hintBox}`}>Run migration 0033_cron_schedule.sql in Supabase to turn this on.</p>
      ) : (
        <form action={saveCronScheduleForm} className="mt-4 grid gap-4 text-sm sm:grid-cols-3">
          <label className="grid gap-1">
            <span className={labelCls}>Run every</span>
            <select name="every" defaultValue={row.every_minutes} className={inputBase}>
              {EVERY_CHOICES.map((m) => (
                <option key={m} value={m}>{m === 0 ? "Paused (only the 11 PM run)" : m < 60 ? `${m} minutes` : m === 60 ? "hour" : `${m / 60} hours`}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1">
            <span className={labelCls}>From (Central)</span>
            <select name="start" defaultValue={row.start_hour} className={inputBase}>
              {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
            </select>
          </label>
          <label className="grid gap-1">
            <span className={labelCls}>Until (Central)</span>
            <select name="end" defaultValue={row.end_hour} className={inputBase}>
              {Array.from({ length: 24 }, (_, i) => i + 1).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
            </select>
          </label>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
            <button className={btnGhost}>Save schedule</button>
            <span className={muted}>
              Now: about {callsPerDay(row)} runs a day.
              {row.last_call_at && <> Last run {DateTime.fromISO(row.last_call_at).setZone(CAL_TZ).toFormat("ccc h:mm a")}.</>}
            </span>
          </div>
          <p className={`text-xs sm:col-span-3 ${muted}`}>
            Paused stops reminders, Google pushes and Training alerts until you turn it back on (Attendance still closes
            out at night). Default: every 30 minutes, 5 AM to midnight (about 38 runs a day). Reminders can arrive up to one interval early, and
            Google calendars can lag by up to one interval. Changes apply within 5 minutes.
          </p>
        </form>
      )}
      {row && <ManualRun lastManual={row.last_manual_at ? DateTime.fromISO(row.last_manual_at).setZone(CAL_TZ).toFormat("ccc h:mm a") : null} />}
    </section>
  );
}
