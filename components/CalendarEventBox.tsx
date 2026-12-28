"use client";
import type { CSSProperties, ReactNode } from "react";
import type { DayHeaderContentArg, EventContentArg, MoreLinkContentArg } from "@fullcalendar/core";

/**
 * Event box contents for FullCalendar: time on its own small line, then the
 * full (wrapping) title, plus the location in week/day views. The look
 * (tint / solid) comes from a cal-ev-<style> class on the wrapper; see
 * app/globals.css. On phones the month and week grids show each event as a
 * one-line, clipped pill (no time), Google Calendar style; that is CSS only.
 */
export default function CalendarEventBox(arg: EventContentArg) {
  return <EventBox arg={arg} />;
}

/** side = what the portal adds at the right end: how many are out, and my answer. */
export function EventBox({ arg, side }: { arg: EventContentArg; side?: ReactNode }) {
  const e = arg.event.extendedProps as { color?: string; location?: string | null };
  const list = arg.view.type.startsWith("list");
  const showWhere = !list && arg.view.type !== "dayGridMonth" && e.location;
  const text = (
    <>
      {!list && !arg.event.allDay && arg.timeText && <span className="cal-ev-time">{arg.timeText}</span>}
      <span className="cal-ev-title">{arg.event.title}</span>
      {showWhere && <span className="cal-ev-where">{e.location}</span>}
      {list && e.location && <span className="cal-ev-where"> · {e.location}</span>}
    </>
  );
  return (
    <div className={`cal-ev${side ? " cal-ev-sided" : ""}`} title={side ? undefined : arg.event.title} style={{ "--ev": e.color ?? arg.event.backgroundColor } as CSSProperties}>
      {side ? <><span className="cal-ev-main">{text}</span><span className="cal-ev-side">{side}</span></> : text}
    </div>
  );
}

/** "+2 more" on wide screens, just "+2" on phones. */
export const calMoreLink = (narrow: boolean) => (arg: MoreLinkContentArg) => (narrow ? `+${arg.num}` : arg.text);

/**
 * Week view on phones: weekday above the day number ("Sun" / "7") so the
 * seven columns fit. Everything else keeps FullCalendar's own text.
 */
export const calDayHeader = (narrow: boolean) => (arg: DayHeaderContentArg) => {
  if (!narrow || arg.view.type !== "timeGridWeek") return arg.text;
  const [wd, md] = arg.text.split(" ");
  const day = md?.split("/").pop();
  if (!day) return arg.text;
  return (
    <span className="cal-dh">
      <span className="cal-dh-wd">{wd}</span>
      <span className="cal-dh-num">{day}</span>
    </span>
  );
};
