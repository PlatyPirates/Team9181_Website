import { saveCalendarViewOnlyForm } from "../actions";
import { btnGhost, card, muted } from "../styles";
import { calendarViewOnly } from "@/lib/calendar/server";
import { createClient } from "@/utils/supabase/server";

/** Lead-only card: freeze calendar edits to save server time (migration 0043). */
export default async function CalendarViewOnly() {
  const on = await calendarViewOnly(await createClient());
  return (
    <section id="calendar-view-only" className={`${card} p-5`}>
      <h2 className="font-display text-xl font-extrabold text-[color:var(--p-text)]">Calendar view-only</h2>
      <p className={`mt-2 max-w-3xl text-sm ${muted}`}>
        Saving calendar changes is one of the heavier things the site does. While this is on, members can still see the
        calendar, its events, who&apos;s coming and comments, but nobody except Leads can add, edit or delete events, approve requests,
        change who&apos;s coming, or comment. Leads can still make changes. Reminders, Google sync and calendar feeds keep working.
      </p>
      <form action={saveCalendarViewOnlyForm} className="mt-4 flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2 font-semibold text-[color:var(--p-text)]">
          <input type="checkbox" name="view_only" defaultChecked={on} className="size-4" />
          Make the calendar view-only
        </label>
        <button className={btnGhost}>Save</button>
        <span className={`text-xs ${on ? "font-semibold text-[#b45309]" : muted}`}>{on ? "On now: members can't change the calendar." : "Off: the calendar works normally."}</span>
      </form>
    </section>
  );
}
