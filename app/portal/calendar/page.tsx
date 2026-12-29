import type { Metadata } from "next";
import { requireMember } from "@/lib/auth";
import { getCalendarContext } from "@/lib/calendar/server";
import { cookies } from "next/headers";
import { CAL_PANE_COOKIE, CAL_PANE_W_COOKIE, asCalPane, asCalPaneW } from "@/lib/calendar/look";
import CalendarPage, { getCalLook } from "./CalendarPage";
import CalendarClient from "./CalendarClient";
import { eyebrow, h1, errorBox, hintBox } from "./styles";

export const metadata: Metadata = { title: "Team Calendar" };

export default async function TeamCalendarPage({ searchParams }: { searchParams: Promise<{ event?: string; occ?: string }> }) {
  const q = await searchParams;
  // ?event= opens that event (the link back from Team Events).
  const open = /^[0-9a-f-]{36}$/i.test(q.event ?? "") ? { eventId: q.event!, occurrence: typeof q.occ === "string" ? q.occ : "" } : null;
  const member = await requireMember("/portal/calendar");
  let ctx;
  try {
    ctx = await getCalendarContext(member);
  } catch {
    ctx = null;
  }
  const title = "Team Calendar";
  if (!ctx) {
    return (
      <main className="mx-auto max-w-[1700px] px-4 py-10 sm:px-6">
        <span className={eyebrow}>CREW</span>
        <h1 className={h1}>{title}</h1>
        <p className={`mt-6 ${errorBox}`}>
          The calendar isn&apos;t set up yet. Run <code>supabase/migrations/0004_calendar.sql</code> in the Supabase SQL editor.
        </p>
      </main>
    );
  }
  return (
    <CalendarPage active="calendar" perms={ctx.perms} over="CREW" title={title} ownHead width="max-w-[1700px] px-4 sm:px-6"
      sub={<p className="max-w-2xl">Meetings, build nights, outreach events and competition weeks. Click a day for its events or to add one, or an event to see who&apos;s coming and comment.</p>}>
      {ctx.teamViewOnly && (
        <p className={`mb-4 ${hintBox}`}>
          {ctx.viewOnly
            ? "The calendar is view-only for now. You can see events, who's coming and comments, but changes are paused. Ask a Lead if something needs changing."
            : "The calendar is view-only for members right now. Leads can still make changes. Turn it off under Admin > Site & server usage."}
        </p>
      )}
      <CalendarClient ctx={ctx} open={open} look={await getCalLook()} pane={asCalPane((await cookies()).get(CAL_PANE_COOKIE)?.value)} paneW={asCalPaneW((await cookies()).get(CAL_PANE_W_COOKIE)?.value)} title={title} />
    </CalendarPage>
  );
}
