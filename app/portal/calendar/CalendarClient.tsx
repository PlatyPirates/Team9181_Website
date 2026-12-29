"use client";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import listPlugin from "@fullcalendar/list";
import interactionPlugin, { type DateClickArg } from "@fullcalendar/interaction";
import luxonPlugin from "@fullcalendar/luxon3";
import type { DateSelectArg, DatesSetArg, DayCellContentArg, DayHeaderContentArg, EventClickArg, EventContentArg, EventHoveringArg, EventInput as FcEvent, EventMountArg, EventSourceFuncArg } from "@fullcalendar/core";
import { EventBox, calDayHeader, calMoreLink } from "@/components/CalendarEventBox";
import useNarrowScreen from "@/components/useNarrowScreen";
import { DateTime } from "luxon";
import { CAL_SIZES, CAL_TZ, passesGroupFilter, type CalSize, type CalendarContext, type GridEvent } from "@/lib/calendar/types";
import { taskHref, todayCT } from "@/lib/tasks";
import { savePrefs } from "./actions";
import EventPanel from "./EventPanel";
import EventForm, { type FormTarget } from "./EventForm";
import { Seg } from "@/components/portal/look";
import { CAL_PANE_COOKIE, type CalLook } from "@/lib/calendar/look";
import SidePane, { SIDE_QUERY } from "./SidePane";
import { PageHead } from "./CalendarShell";
import { addDays, longDay, shortDay, ymd, type OutLooks } from "@/lib/calendar/attendance";
import useAttendance, { answersFor } from "./useAttendance";
import { DayMarks, EventMarks, PeopleLists, PersonRow, STATUS_TEXT, StatusIcon, Totals } from "./WhosOut";
import Pop, { PopHead, spotOf, type Spot } from "./Pop";
import StatusPicker from "./StatusPicker";
import BlockDates from "./BlockDates";
import DaySheet from "./DaySheet";
import OutLookMenu from "./OutLookMenu";
import { live } from "./feeds";
import AppFrame, { Agenda, MonthSplit, PickedDay, Swipe, type AppView, type DueItem } from "@/app/calendar-app/AppFrame";
import type { CalStore } from "@/app/calendar-app/store";
import { InstallNudge } from "@/app/calendar-app/Install";
import { keep, kept } from "@/lib/calendar/kept";
import { btnCta, btnGhost, chip, hintBox, muted } from "./styles";

const cellDay = (d: Date) => DateTime.fromJSDate(d, { zone: "utc" }).toFormat("yyyy-MM-dd");
const APP_GRID: Record<Exclude<AppView, "agenda">, string> = { month: "dayGridMonth", week: "timeGridWeek", day: "timeGridDay" };
/** How far the app's agenda goes at a time (who's coming is asked for up to 100 days). */
const AGENDA_DAYS = 90;
type Hover = { spot: Spot; ev: GridEvent } | { spot: Spot; day: string };

const browserZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || CAL_TZ;
  } catch {
    return CAL_TZ;
  }
};

const dueToFc = (t: DueItem, kind: "training" | "task" | "pay"): FcEvent => ({
  id: t.id, title: t.title, start: t.date, allDay: true, backgroundColor: t.color, borderColor: t.color, textColor: "#ffffff",
  classNames: ["cal-training"], extendedProps: { kind, url: t.url, color: t.color },
});

export default function CalendarClient({ ctx, open = null, look, pane = false, paneW = null, title, app }: { ctx: CalendarContext; open?: { eventId: string; occurrence: string } | null; look: CalLook; /** The details panel on the right is on (computers). */ pane?: boolean; /** How wide it was dragged. */ paneW?: number | null; title: string; /** The Calendar app (/calendar-app): its own screen around the same calendar, and a copy on the device. */ app?: CalStore }) {
  const calRef = useRef<FullCalendar>(null);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(ctx.hiddenGroups));
  const [localTz, setLocalTz] = useState(ctx.showLocalTz);
  const [size, setSize] = useState<CalSize>(ctx.calSize);
  const [panel, setPanel] = useState<{ eventId: string; occurrence: string } | null>(open);
  const [form, setForm] = useState<FormTarget | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  /** The team event just made from the form. Stays up until it's closed. */
  const [draftId, setDraftId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Who's out: what the calendar shows now, and which little window is open.
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const { att, missing, reload: reloadAtt } = useAttendance(ctx, range?.from ?? null, range?.to ?? null, Boolean(app));
  /** Goes up with each reload, so an event open in the panel on the right loads its answers again too. */
  const [fresh, setFresh] = useState(0);
  const reload = useCallback(() => { reloadAtt(); setFresh((n) => n + 1); }, [reloadAtt]);
  const [looks, setLooks] = useState<OutLooks>(ctx.outLooks);
  const [shown, setShown] = useState<GridEvent[]>([]);
  const [status, setStatus] = useState<{ ev: GridEvent; spot: Spot } | null>(null);
  const [daySheet, setDaySheet] = useState<{ day: string; spot: Spot | null } | null>(null);
  const [block, setBlock] = useState<{ start: { from: string; to: string } | null; dragged?: boolean } | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** A press and hold just opened my answer, so the click that follows isn't one. */
  const held = useRef(0);
  /** The app: when a swipe last moved. Letting go of one can count as a tap on the day it began on. */
  const swiped = useRef(0);
  const notATap = () => Date.now() - held.current < 600 || Date.now() - swiped.current < 150;
  const who = answersFor(ctx);
  // Only the app uses these: its view, the picked day, and where the agenda starts.
  const feeds = app?.feeds ?? live;
  const [today, setToday] = useState(() => ymd(Date.now()));
  const [view, setViewNow] = useState<AppView>(() => (app && kept<AppView>("view")) || "month");
  const [picked, setPicked] = useState(today);
  /** The picked day's details are put away, so the month has the whole screen. */
  const [shut, setShut] = useState(() => Boolean(app && kept<boolean>("shut")));
  /** No day is picked: it was tapped again, or left behind in another month. */
  const [none, setNone] = useState(shut);
  /** The details aren't sliding. */
  const [still, setStill] = useState(true);
  const [heading, setHeading] = useState("");
  const [agendaFrom, setAgendaFrom] = useState(today);
  const [dues, setDues] = useState<{ training: DueItem[]; tasks: DueItem[]; pays: DueItem[] }>({ training: [], tasks: [], pays: [] });
  const [lookOpen, setLookOpen] = useState(false);
  // The panel on the right (computers): on or hidden, and the day it shows. A clicked event is `panel`, as everywhere.
  const [paneOn, setPaneOn] = useState(pane && !app);
  const [sideDay, setSideDay] = useState<string | null>(null);
  const roomy = useNarrowScreen(SIDE_QUERY);
  const side = paneOn && roomy;
  // FullCalendar only notices the window changing size, not the panel beside it being dragged, shown or hidden.
  const gridBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = gridBox.current;
    if (!el) return;
    let w = el.offsetWidth, frame = 0;
    const watch = new ResizeObserver(() => {
      if (el.offsetWidth === w) return;
      w = el.offsetWidth;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => calRef.current?.getApi().updateSize());
    });
    watch.observe(el);
    return () => { watch.disconnect(); cancelAnimationFrame(frame); };
  }, []);
  const [, startTransition] = useTransition();
  const narrow = useNarrowScreen();
  const outs = looks[narrow ? "phone" : "wide"];
  // Phones: month cells hold a few one-line pills, then "+N".
  const maxEvents = narrow ? (size === "compact" ? 2 : size === "large" ? 4 : 3) : 5;

  const zone = useMemo(() => browserZone(), []);
  const [loadedAt] = useState(() => Date.now());
  const differentZone = zone !== CAL_TZ;
  const displayZone = localTz && differentZone ? zone : CAL_TZ;
  const zoneLabel = displayZone === CAL_TZ ? "Central time (CT)" : `your time zone (${DateTime.now().setZone(zone).toFormat("ZZZZ")})`;

  const myGroups = useMemo(() => new Set(ctx.myGroupIds), [ctx.myGroupIds]);
  const viewerIds = useMemo(() => new Set([ctx.me.id, ...ctx.students.map((s) => s.id)]), [ctx.me.id, ctx.students]);
  const filterGroups = ctx.groups.filter((g) => myGroups.has(g.id));
  const canCreate =
    ctx.perms.includes("create_personal") || ctx.perms.includes("request_team_event") ||
    ctx.perms.includes("create_team_event") || ctx.perms.includes("create_for_student");

  const toFc = useCallback((e: GridEvent): FcEvent => {
    const wallDate = (iso: string) => DateTime.fromISO(iso, { zone: "utc" }).setZone(CAL_TZ).toFormat("yyyy-MM-dd");
    const classNames = [e.status === "pending" ? "cal-pending" : "", e.isPrivate ? "cal-private" : ""].filter(Boolean);
    return {
      id: `${e.eventId}|${e.occurrence}`,
      title: `${e.status === "pending" ? "Pending: " : ""}${e.title}`,
      start: e.allDay ? wallDate(e.start) : e.start,
      end: e.allDay ? wallDate(e.end) : e.end,
      allDay: e.allDay,
      backgroundColor: e.color,
      borderColor: e.color,
      textColor: "#ffffff",
      classNames,
      extendedProps: e,
    };
  }, []);

  // Refetches whenever the filter changes (new function = new source).
  const events = useCallback(
    (info: EventSourceFuncArg, ok: (ev: FcEvent[]) => void, fail: (err: Error) => void) => {
      feeds.events(info.start.toISOString(), info.end.toISOString())
        .then((all) => {
          setLoadError(null);
          const list = all.filter((e) =>
            // Team events follow the Show chips even when you made them; only
            // personal events of yours (or your student's) always show.
            passesGroupFilter(e.groupIds, myGroups, hidden, e.isPrivate && (viewerIds.has(e.createdBy ?? "") || viewerIds.has(e.onBehalfOf ?? ""))),
          );
          setShown(list);
          ok(list.map(toFc));
        })
        .catch((err: Error) => {
          setLoadError(err.message);
          fail(err);
        });
    },
    [feeds, hidden, myGroups, viewerIds, toFc],
  );

  // The member's own training due dates (Training app), as all-day items.
  const trainingDue = useCallback(
    (info: EventSourceFuncArg, ok: (ev: FcEvent[]) => void) => {
      feeds.training(info.startStr.slice(0, 10), info.endStr.slice(0, 10)).then((items) => {
        const list = items.map((t) => ({ id: `trn-${t.id}`, title: t.title, date: t.date, url: t.url, color: t.overdue ? "#b91c1c" : "#b45309" }));
        setDues((d) => ({ ...d, training: list }));
        ok(list.map((t) => dueToFc(t, "training")));
      }).catch(() => ok([]));
    },
    [feeds],
  );
  // The member's own task due dates (Tasks app), straight from Supabase.
  const tasksDue = useCallback(
    (info: EventSourceFuncArg, ok: (ev: FcEvent[]) => void) => {
      feeds.tasks(info.startStr.slice(0, 10), info.endStr.slice(0, 10)).then((items) => {
        const now = todayCT();
        const list = items.map((t) => ({ id: `tsk-${t.id}`, title: `Task due: ${t.title}`, date: t.due_on, url: taskHref(t.number), color: t.due_on < now ? "#b91c1c" : "#0e7490" }));
        setDues((d) => ({ ...d, tasks: list }));
        ok(list.map((t) => dueToFc(t, "task")));
      }).catch(() => ok([]));
    },
    [feeds],
  );
  // Payments and expiry dates (Finances and Team Credentials), for people who can see them there. They stay out of Google Calendar.
  const paysDue = useCallback(
    (info: EventSourceFuncArg, ok: (ev: FcEvent[]) => void) => {
      feeds.pays(info.startStr.slice(0, 10), info.endStr.slice(0, 10)).then((items) => {
        const list = items.map((p) => ({ id: `pay-${p.id}`, title: p.title, date: p.due_on, url: p.url, color: p.overdue ? "#b91c1c" : "#166534" }));
        setDues((d) => ({ ...d, pays: list }));
        ok(list.map((p) => dueToFc(p, "pay")));
      }).catch(() => ok([]));
    },
    [feeds],
  );
  const sources = useMemo(() => [{ events }, { events: trainingDue }, { events: tasksDue }, { events: paysDue }], [events, trainingDue, tasksDue, paysDue]);

  const refresh = () => {
    reload();
    if (app) void app.reload(); // draws itself again when it's back, below
    else calRef.current?.getApi().refetchEvents();
  };

  // The app: draw again when its copy changes, and load the agenda, which isn't part of the grid.
  const version = app?.version;
  const [drawn, setDrawn] = useState(version);
  if (version !== drawn) { setDrawn(version); setToday(ymd(Date.now())); }
  useEffect(() => {
    if (version === undefined) return;
    if (view !== "agenda") { calRef.current?.getApi().refetchEvents(); return; }
    const start = DateTime.fromISO(agendaFrom, { zone: CAL_TZ }), end = start.plus({ days: AGENDA_DAYS });
    const info = { start: start.toJSDate(), end: end.toJSDate(), startStr: start.toISODate()!, endStr: end.toISODate()!, timeZone: CAL_TZ };
    const none = () => {};
    events(info, none, none);
    trainingDue(info, none);
    tasksDue(info, none);
    paysDue(info, none);
  }, [version, view, agendaFrom, events, trainingDue, tasksDue, paysDue]);
  const lastVersion = useRef(version);
  useEffect(() => { if (lastVersion.current !== version) { lastVersion.current = version; reload(); } }, [version, reload]);
  const say = (message: string) => {
    setToast(message);
    setTimeout(() => setToast(null), 5000);
  };

  const toggleGroup = (id: string) => {
    const next = new Set(hidden);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setHidden(next);
    startTransition(() => void savePrefs({ hiddenGroups: [...next] }));
  };

  const shownCount = filterGroups.filter((g) => !hidden.has(g.id)).length;
  const showAll = () => {
    const next = new Set([...hidden].filter((id) => !filterGroups.some((g) => g.id === id)));
    setHidden(next);
    startTransition(() => void savePrefs({ hiddenGroups: [...next] }));
  };

  const toggleZone = () => {
    const next = !localTz;
    setLocalTz(next);
    startTransition(() => void savePrefs({ showLocalTz: next }));
  };

  const changeSize = (next: CalSize) => {
    setSize(next);
    // Let FullCalendar re-measure once the new row/slot heights apply.
    requestAnimationFrame(() => calRef.current?.getApi().updateSize());
    startTransition(() => void savePrefs({ calSize: next }));
  };

  const newOn = (date: string) => setForm({ kind: "new", date, time: null });

  const showDay = (open: boolean) => { setShut(!open); setStill(false); keep("shut", !open); };
  const tapped = useRef({ day: "", at: 0 });
  /** In the app's month: tap a day for its details, tap it again to let go of it and put them away. */
  const tapDay = (day: string) => {
    // One tap can arrive twice: from the marks under the date and from the day itself.
    const again = tapped.current.day === day && Date.now() - tapped.current.at < 400;
    if (again || notATap()) return;
    tapped.current = { day, at: Date.now() };
    const open = shut || none || day !== picked;
    showDay(open);
    setNone(!open);
    setPicked(day);
  };
  // What the details show: today when no day is picked. While they slide away, still the day they had.
  const paneDay = shut && none && still ? today : picked;

  /** With the panel: a click on a day shows it there. */
  const showSide = (day: string) => { hide(); setPanel(null); setSideDay(day); };
  const togglePane = () => {
    document.cookie = `${CAL_PANE_COOKIE}=${paneOn ? "off" : "on"}; path=/; max-age=31536000; samesite=lax`;
    setPaneOn(!paneOn);
    setPanel(null);
    setSideDay(null);
  };

  const onDateClick = (arg: DateClickArg) => {
    if (notATap()) return;
    const date = arg.dateStr.slice(0, 10);
    if (app && arg.view.type === "dayGridMonth") return tapDay(date);
    if (side && arg.view.type === "dayGridMonth") return showSide(date);
    const marks = (arg.jsEvent.target as Element | null)?.closest?.("[data-out-day]");
    // The marks under a date open that day. On a phone the whole day does, because the marks are too small to tap.
    if (att && outs.style !== "off" && arg.allDay && (marks || (narrow && arg.view.type === "dayGridMonth"))) {
      openDay(date, spotOf(marks ?? arg.dayEl));
      return;
    }
    if (!canCreate) return;
    // Month view gives a day; the time grids give a time. Forms are in Central.
    if (arg.allDay) {
      newOn(date);
      return;
    }
    const c = DateTime.fromISO(arg.dateStr, { setZone: true }).setZone(CAL_TZ);
    setForm({ kind: "new", date: c.toFormat("yyyy-MM-dd"), time: c.toFormat("HH:mm") });
  };

  const openDay = (day: string, spot: Spot) => { if (side) return showSide(day); hide(); setDaySheet({ day, spot }); };
  const openStatus = (ev: GridEvent, spot: Spot) => { hide(); setStatus({ ev, spot }); };
  const hide = () => { clearTimeout(hoverTimer.current); setHover(null); };
  useEffect(() => () => clearTimeout(hoverTimer.current), []);
  const canHover = () => window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const hoverSoon = (h: Hover) => {
    if (!canHover()) return;
    clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setHover(h), 250);
  };
  const isTeam = (e: GridEvent | { kind?: string }): e is GridEvent => "eventId" in e;
  const onHover = (arg: EventHoveringArg) => {
    const e = arg.event.extendedProps as GridEvent;
    if (att && outs.style !== "off" && isTeam(e) && att.asks(e)) hoverSoon({ ev: e, spot: spotOf(arg.el) });
  };

  // Press and hold an event to change my answer. The latest values are read when it fires.
  const holdRef = useRef<(e: GridEvent, el: Element) => boolean>(() => false);
  useEffect(() => {
    holdRef.current = (e, el) => {
      if (!att || ctx.viewOnly || !att.asks(e)) return false;
      held.current = Date.now();
      navigator.vibrate?.(12);
      openStatus(e, spotOf(el));
      return true;
    };
  });
  const onMount = useCallback((arg: EventMountArg) => {
    const e = arg.event.extendedProps as GridEvent;
    if (!e.eventId) return;
    let timer: ReturnType<typeof setTimeout> | undefined, x = 0, y = 0, touch = false, fired = false;
    const stop = () => clearTimeout(timer);
    arg.el.addEventListener("pointerdown", (p) => {
      if (p.button !== 0) return;
      [x, y, touch] = [p.clientX, p.clientY, p.pointerType !== "mouse"];
      stop();
      fired = false;
      timer = setTimeout(() => { fired = holdRef.current(e, arg.el); }, 450);
    });
    arg.el.addEventListener("pointermove", (p) => { if (Math.hypot(p.clientX - x, p.clientY - y) > 10) stop(); });
    for (const t of ["pointerup", "pointercancel", "pointerleave"]) arg.el.addEventListener(t, () => { stop(); if (fired) held.current = Date.now(); fired = false; });
    arg.el.addEventListener("contextmenu", (c) => { if (touch) c.preventDefault(); });
  }, []);

  const eventContent = (arg: EventContentArg) => {
    const e = arg.event.extendedProps as GridEvent;
    if (!att || !isTeam(e) || !att.asks(e)) return <EventBox arg={arg} />;
    const sum = att.summary(e);
    const st = att.status(who, e);
    const mine = outs.mine && (st.sure || st.is !== "yes" || att.expected(e).has(who));
    const over = Date.parse(e.end) < loadedAt;
    // A phone's boxes are tiny, so there only an answer that isn't plain "coming" takes up room.
    const icon = mine && (!narrow || st.is !== "yes") && !(over && st.is === "yes");
    if (!icon && (outs.style === "off" || !sum.out.length)) return <EventBox arg={arg} />;
    const size = narrow ? 12 : 20;
    return (
      <EventBox arg={arg} side={<>
        <EventMarks sum={sum} look={outs} blocked={new Set(arg.view.type.startsWith("list") ? [] : att.out(ymd(e.start)).map((p) => p.id))} />
        {icon && (narrow || ctx.viewOnly
          ? <span title={`You: ${STATUS_TEXT[st.is]}`}><StatusIcon status={st} size={size} /></span>
          : <button type="button" data-status className="out-mine" aria-label={`Your answer for ${e.title}: ${STATUS_TEXT[st.is]}. Change it`}><StatusIcon status={st} size={size} /></button>)}
      </>} />
    );
  };

  const dayMarks = (day: string) => att && outs.style !== "off" && att.out(day).length > 0 && (
    <button type="button" data-out-day={day} className="out-day" aria-label={`${longDay(day)}: ${att.out(day).length} out`}
      onClick={(x) => (app && calRef.current?.getApi().view.type === "dayGridMonth" ? tapDay(day) : openDay(day, spotOf(x.currentTarget)))}
      onMouseEnter={(x) => hoverSoon({ day, spot: spotOf(x.currentTarget) })} onMouseLeave={hide}>
      <DayMarks att={att} day={day} look={outs} narrow={narrow} prev={addDays(day, -1)} next={addDays(day, 1)} />
    </button>
  );
  const dayCell = (arg: DayCellContentArg) => {
    if (arg.view.type !== "dayGridMonth") return arg.dayNumberText;
    const day = cellDay(arg.date);
    const n = att && outs.style === "band" && !narrow ? att.out(day).length : 0;
    return <><span className="out-date">{n > 0 && <span className="out-n">{n} out</span>}<span>{arg.dayNumberText}</span></span>{dayMarks(day)}</>;
  };
  const dayHeader = (arg: DayHeaderContentArg) => {
    const text = calDayHeader(narrow)(arg);
    if (!arg.view.type.startsWith("timeGrid")) return text;
    return <span className="out-head">{text}{dayMarks(cellDay(arg.date))}</span>;
  };
  const onDates = (arg: DatesSetArg) => {
    setRange({ from: arg.start.toISOString(), to: arg.end.toISOString() });
    if (!app) {
      // The panel can only show days the calendar has loaded.
      const at = (d: Date) => DateTime.fromJSDate(d, { zone: displayZone }).toFormat("yyyy-MM-dd");
      setSideDay((d) => (d && d >= at(arg.start) && d < at(arg.end) ? d : null));
      return;
    }
    const first = DateTime.fromJSDate(arg.view.currentStart, { zone: displayZone }), last = DateTime.fromJSDate(arg.view.currentEnd, { zone: displayZone }).minus({ days: 1 });
    const from = first.toFormat("yyyy-MM-dd"), to = last.toFormat("yyyy-MM-dd");
    setHeading(arg.view.type === "dayGridMonth" ? first.toFormat("MMMM yyyy") : from === to ? first.toFormat("ccc, MMM d") : first.month === last.month ? `${first.toFormat("MMM d")} to ${last.day}` : `${first.toFormat("MMM d")} to ${last.toFormat("MMM d")}`);
    if (shut && (picked < from || picked > to)) setNone(true);
    // Going to another month picks today if it's there, else the first day.
    setPicked((d) => (d >= from && d <= to ? d : today >= from && today <= to ? today : from));
  };
  const onSelect = (arg: DateSelectArg) => {
    calRef.current?.getApi().unselect();
    const from = arg.startStr.slice(0, 10), to = addDays(arg.endStr.slice(0, 10), -1);
    if (to > from) { hide(); setBlock({ start: { from, to }, dragged: true }); }
  };

  const onEventClick = (arg: EventClickArg) => {
    hide();
    if (notATap()) return;
    // In the app on a phone, a tap anywhere on a day picks it: its events are right below, big enough to tap.
    if (app && narrow && arg.view.type === "dayGridMonth") {
      const cell = document.elementsFromPoint(arg.jsEvent.clientX, arg.jsEvent.clientY).find((x) => x.matches("td[data-date]"));
      return tapDay(cell?.getAttribute("data-date") ?? ymd(arg.event.start!.getTime()));
    }
    if (["training", "task", "pay"].includes((arg.event.extendedProps as { kind?: string }).kind ?? "")) {
      window.location.assign((arg.event.extendedProps as { url: string }).url);
      return;
    }
    const e = arg.event.extendedProps as GridEvent;
    const mine = (arg.jsEvent.target as Element | null)?.closest?.("[data-status]");
    if (mine) return openStatus(e, spotOf(mine));
    if (side) setSideDay(ymd(e.start));
    setPanel({ eventId: e.eventId, occurrence: e.occurrence });
  };

  const done = (message?: string, teamEventId?: string) => {
    setForm(null);
    setDraftId(teamEventId ?? null);
    if (message) {
      setToast(message);
      setTimeout(() => setToast(null), 5000);
    }
    refresh();
  };

  const isNew = look === "new";
  const groupFilter = (
    <>
      {/* Phones: the group chips fold into one checklist dropdown. */}
      <details className="group relative min-w-0 flex-[1_1_8rem] sm:hidden">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-lg border border-[color:var(--p-border-strong)] px-3 py-2 font-mono text-xs uppercase tracking-[0.12em] text-[color:var(--p-text)] in-data-[cal-look=new]:py-[7px] in-data-[cal-look=new]:font-[family-name:var(--font-body)] in-data-[cal-look=new]:font-semibold in-data-[cal-look=new]:normal-case in-data-[cal-look=new]:tracking-normal [&::-webkit-details-marker]:hidden">
          <span className="truncate">
            Show: {shownCount === filterGroups.length ? "All groups" : `${shownCount} of ${filterGroups.length}`}
          </span>
          <svg viewBox="0 0 24 24" aria-hidden className="size-4 shrink-0 transition-transform group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
        </summary>
        <div role="group" aria-label="Show events for" className="portal-surface absolute left-0 top-full z-30 mt-1.5 w-[min(18rem,calc(100vw-2rem))] rounded-lg border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] py-1 shadow-xl">
          {filterGroups.map((g) => (
            <label key={g.id} className="flex cursor-pointer items-center gap-3 px-3 py-2 font-mono text-xs uppercase tracking-[0.1em] text-[color:var(--p-text)] in-data-[cal-look=new]:font-[family-name:var(--font-body)] in-data-[cal-look=new]:text-sm in-data-[cal-look=new]:normal-case in-data-[cal-look=new]:tracking-normal hover:bg-[color:var(--p-hint-bg)]">
              <input type="checkbox" className="size-4 accent-[color:var(--p-cta-bg)]" checked={!hidden.has(g.id)} onChange={() => toggleGroup(g.id)} />
              {g.name}
            </label>
          ))}
          {shownCount < filterGroups.length && (
            <button type="button" onClick={showAll} className="mt-1 w-full border-t border-[color:var(--p-border)] px-3 pb-1 pt-2 text-left text-xs underline text-[color:var(--p-accent)]">
              Show all
            </button>
          )}
        </div>
      </details>
      <div className="hidden flex-wrap items-center gap-2 sm:flex" role="group" aria-label="Show events for">
        <span
          className={`${muted} text-sm`}
          title="Turn a group off to hide events sent only to that group. An event sent to several groups stays while any of them is on, so events for All Members show until All Members is off too."
        >
          Show:
        </span>
        {filterGroups.map((g) => {
          const on = !hidden.has(g.id);
          return (
            <button
              key={g.id}
              type="button"
              onClick={() => toggleGroup(g.id)}
              aria-pressed={on}
              title={on ? `Hide events for ${g.name}` : `Show events for ${g.name}`}
              className={`${isNew ? "rounded-full px-3 py-1 text-xs font-semibold" : chip} border ${
                on
                  ? "border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]"
                  : "border-[color:var(--p-border-strong)] text-[color:var(--p-text-muted)] line-through"
              }`}
            >
              {g.name}
            </button>
          );
        })}
      </div>
    </>
  );
  const newButton = canCreate && (
    <button type="button" className={`${btnCta} shrink-0`} onClick={() => setForm({ kind: "new", date: (side && sideDay) || DateTime.now().setZone(CAL_TZ).toFormat("yyyy-MM-dd"), time: null })}>
      + New event
    </button>
  );
  const blockButton = att && !ctx.viewOnly && (
    <button type="button" className={`${btnGhost} shrink-0`} onClick={() => setBlock({ start: null })}>I&apos;ll be out</button>
  );
  const outMenu = att && (
    <OutLookMenu looks={looks} narrow={narrow} lead={ctx.me.role === "lead"} team={ctx.teamOutLooks} onChange={setLooks}
      className={isNew
        ? "portal-surface whitespace-nowrap rounded-[9px] border border-[color:var(--t-band-line)] bg-[color:var(--p-surface)] px-3 py-[7px] text-xs font-semibold text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)]"
        : "underline hover:text-[color:var(--p-accent)]"} />
  );
  const paneButton = !app && (
    <button type="button" aria-pressed={paneOn} onClick={togglePane} className={`hidden min-[1200px]:block ${isNew
      ? "portal-surface whitespace-nowrap rounded-[9px] border border-[color:var(--t-band-line)] bg-[color:var(--p-surface)] px-3 py-[7px] text-xs font-semibold text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)]"
      : "underline hover:text-[color:var(--p-accent)]"}`}>{paneOn ? "Hide details panel" : "Show details panel"}</button>
  );
  const zoneNote = (
    <>
      <span>All times shown in {zoneLabel}.</span>
      {differentZone && (
        <button type="button" onClick={toggleZone} className="underline hover:text-[color:var(--p-accent)]">
          {localTz ? "Show Central time instead" : "Show in my time zone"}
        </button>
      )}
    </>
  );

  const notices = (
    <>
      {/* Floats, so the calendar doesn't jump while you answer a few events in a row. */}
      {toast && <p className="portal-surface fixed inset-x-4 bottom-20 z-[70] mx-auto w-fit max-w-md rounded-xl border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] px-4 py-2.5 text-sm font-semibold text-[color:var(--p-text)] shadow-xl md:bottom-6" role="status">{toast}</p>}
      {draftId && (
        <div className={`mt-3 flex flex-wrap items-center gap-3 ${hintBox}`} role="status">
          <span>It&apos;s in Team Events as a draft. Fill in the rest there, then publish it.</span>
          <a href={`/portal/events/${draftId}/edit`} className={btnCta}>Finish the team event</a>
          <button type="button" className={`text-xs ${muted} underline`} onClick={() => setDraftId(null)}>Later</button>
        </div>
      )}
      {missing && ctx.me.role === "lead" && <p className={`mt-3 ${hintBox}`}>To see who&apos;s out and coming, run <code>supabase/migrations/0108_calendar_whos_out.sql</code> in Supabase. Only Leads see this.</p>}
      {loadError && <p className="mt-3 text-sm text-[color:var(--p-error-text)]">{loadError}</p>}
    </>
  );

  const grid = (
      <div className={`cal-theme cal-ev-${ctx.eventStyle} ${app ? "cal-app h-full" : `cal-size-${size} ${side ? "cal-side" : ""} portal-surface -mx-2 rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-1.5 in-data-[cal-look=new]:rounded-[14px] in-data-[cal-look=new]:border-[color:var(--t-line)] sm:mx-0 sm:p-4`}`}>
        <FullCalendar
          ref={calRef}
          plugins={[dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin, luxonPlugin]}
          key={app ? view : "grid"}
          initialView={app && view !== "agenda" ? APP_GRID[view] : "dayGridMonth"}
          initialDate={app ? picked : undefined}
          timeZone={displayZone}
          headerToolbar={!app && { left: "prev,next today", center: "title", right: "dayGridMonth,timeGridWeek,timeGridDay,listMonth" }}
          buttonText={{ today: "Today", month: "Month", week: "Week", day: "Day", list: "Agenda" }}
          height={app ? "100%" : "auto"}
          expandRows={Boolean(app)}
          fixedWeekCount={!app}
          dayMaxEvents={app ? true : maxEvents}
          // "+3" picks the day in the app. (Anything but a view's name or nothing keeps FullCalendar's own popover shut.)
          moreLinkClick={app ? (x) => { tapDay(cellDay(x.date)); return true as unknown as string; } : side ? (x) => { showSide(cellDay(x.date)); return true as unknown as string; } : "popover"}
          dayCellClassNames={app ? (x) => (!none && x.view.type === "dayGridMonth" && cellDay(x.date) === picked ? "cal-picked" : "") : side ? (x) => (x.view.type === "dayGridMonth" && cellDay(x.date) === sideDay ? "cal-picked" : "") : undefined}
          moreLinkContent={calMoreLink(narrow)}
          dayHeaderContent={dayHeader}
          dayCellContent={dayCell}
          datesSet={onDates}
          eventMouseEnter={onHover}
          eventMouseLeave={hide}
          eventDidMount={onMount}
          selectable={Boolean(att) && !ctx.viewOnly}
          selectMinDistance={8}
          selectLongPressDelay={500}
          selectAllow={(s) => s.allDay}
          select={onSelect}
          allDayText={narrow ? "all day" : "all-day"}
          eventDisplay="block"
          eventContent={eventContent}
          nowIndicator
          eventSources={sources}
          eventClick={onEventClick}
          dateClick={onDateClick}
          eventTimeFormat={{ hour: "numeric", minute: "2-digit", meridiem: "short" }}
          slotMinTime={app ? "00:00:00" : "06:00:00"}
          scrollTime="15:00:00"
        />
      </div>
  );

  const eventPanel = panel && (
    <EventPanel
      key={`${panel.eventId}|${panel.occurrence}`}
      ctx={ctx}
      eventId={panel.eventId}
      occurrence={panel.occurrence}
      zone={displayZone}
      inline={side}
      fresh={fresh}
      saved={app && (shown.find((e) => e.eventId === panel.eventId && e.occurrence === panel.occurrence) ?? null)}
      onClose={() => setPanel(null)}
      onChanged={(msg) => {
        if (msg) {
          setToast(msg);
          setTimeout(() => setToast(null), 5000);
        }
        refresh();
      }}
      onBlock={(day) => { setPanel(null); setBlock({ start: { from: day, to: day } }); }}
      onEdit={(target) => {
        setPanel(null);
        setForm(target);
      }}
    />
  );

  const pops = (
    <>
      {hover && att && !status && !daySheet && !block && (!panel || side) && !form && (
        <Pop spot={hover.spot} label="Who's out" hover width={"ev" in hover ? 330 : 300}>
          {"ev" in hover
            ? <><PopHead title={hover.ev.title} /><Totals sum={att.summary(hover.ev)} /><PeopleLists sum={att.summary(hover.ev)} compact /></>
            : <><PopHead title={longDay(hover.day)} sub={`${att.out(hover.day).length} out`} /><ul className="grid grid-cols-2 gap-x-3 gap-y-2">{att.out(hover.day).map((p) => <PersonRow key={p.id} p={p} />)}</ul></>}
        </Pop>
      )}
      {daySheet && att && (
        <DaySheet day={daySheet.day} spot={daySheet.spot} att={att} events={shown} who={who} viewOnly={ctx.viewOnly} zone={displayZone}
          onClose={() => setDaySheet(null)}
          onOpen={(e) => { setDaySheet(null); setPanel({ eventId: e.eventId, occurrence: e.occurrence }); }}
          onStatus={openStatus}
          onBlock={() => { setBlock({ start: { from: daySheet.day, to: daySheet.day } }); setDaySheet(null); }}
          onNew={canCreate ? () => { setDaySheet(null); newOn(daySheet.day); } : undefined} />
      )}
      {status && att && (
        <Pop spot={status.spot} label={`Your answer for ${status.ev.title}`} onClose={() => { if (Date.now() - held.current > 600) setStatus(null); }} width={330}>
          <PopHead title={status.ev.title} sub={`${longDay(ymd(status.ev.start))}${status.ev.allDay ? "" : `, ${DateTime.fromISO(status.ev.start).setZone(displayZone).toFormat("h:mm a")}`}${who === ctx.me.id ? "" : ` · for ${att.people.get(who)?.name ?? "your student"}`}`} onClose={() => setStatus(null)} />
          <StatusPicker ev={status.ev} who={who} whose={who === ctx.me.id ? "" : att.people.get(who)?.name ?? "Your student"} status={att.status(who, status.ev)}
            onSaved={() => { setStatus(null); say(`Saved your answer for ${status.ev.title}.`); reload(); }}
            onBlock={() => { const d = ymd(status.ev.start); setStatus(null); setDaySheet(null); setBlock({ start: { from: d, to: d } }); }} />
        </Pop>
      )}
      {block && (
        <BlockDates ctx={ctx} att={att} start={block.start} person={who} onClose={() => setBlock(null)} onSaved={(m) => { say(m); reload(); }}
          onNewEvent={block.dragged && canCreate && block.start ? () => { const d = block.start!.from; setBlock(null); newOn(d); } : undefined} />
      )}

      {!side && eventPanel}
      {form && <EventForm ctx={ctx} target={form} onClose={() => setForm(null)} onDone={done} />}
    </>
  );

  if (app) {
    const tools = { att: outs.style === "off" && !outs.mine ? null : att, who, zone: displayZone, viewOnly: ctx.viewOnly || app.offline, onStatus: openStatus, onOpen: (e: GridEvent) => setPanel({ eventId: e.eventId, occurrence: e.occurrence }) };
    const due = [...dues.training, ...dues.tasks, ...dues.pays];
    const cal = () => calRef.current?.getApi();
    const onSwipe = () => { swiped.current = Date.now(); };
    const turn = (by: 1 | -1) => (by > 0 ? cal()?.next() : cal()?.prev());
    const agendaEnd = addDays(agendaFrom, AGENDA_DAYS - 1);
    const pick = (day: string) => { setPicked(day); setNone(false); if (view === "agenda") setAgendaFrom(day); else cal()?.gotoDate(day); };
    const mayAdd = canCreate && !app.offline;
    const mayBlock = Boolean(att) && !ctx.viewOnly && !app.offline;
    return (
      <>
        <AppFrame ctx={ctx} store={app} view={view} title={view === "agenda" ? `${shortDay(agendaFrom)} to ${shortDay(agendaEnd)}` : heading} at={view === "agenda" ? agendaFrom : picked}
          onView={(v) => { if (v === "agenda") setAgendaFrom(picked < today || view === "month" ? today : picked); keep("view", v); setViewNow(v); }}
          onGo={(by) => { if (view === "agenda") setAgendaFrom(addDays(agendaFrom, by * AGENDA_DAYS)); else if (by > 0) cal()?.next(); else cal()?.prev(); }}
          onToday={() => pick(today)} onDate={(day) => { showDay(true); pick(day); }}
          groups={filterGroups.map((g) => ({ id: g.id, name: g.name, on: !hidden.has(g.id), toggle: () => toggleGroup(g.id) }))}
          onNew={mayAdd ? () => newOn(view === "agenda" ? today : picked) : undefined}
          onBlock={mayBlock ? () => setBlock({ start: null }) : undefined}
          onLook={att ? () => setLookOpen(true) : undefined}
          zone={differentZone ? { label: zoneLabel, other: localTz ? "Show Central time" : "Show my time zone", swap: toggleZone } : null}>
          {ctx.teamViewOnly && <p className="mb-0! border-b border-[color:var(--p-hint-border)] bg-[color:var(--p-hint-bg)] px-3 py-1 text-center text-xs">{ctx.viewOnly ? "The calendar is view-only for now." : "View-only for members right now. Leads can still make changes."}</p>}
          {notices}
          {view === "agenda" ? (
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain"><Agenda from={agendaFrom} days={AGENDA_DAYS} today={today} events={shown} dues={due} {...tools} /></div>
          ) : (
            view === "month" ? (
              <MonthSplit open={!shut} day={paneDay} onSwipe={onSwipe} onHide={() => showDay(false)} onOpen={() => { setPicked(paneDay); setNone(false); showDay(true); }}
                // The month has more or less room now, so FullCalendar works out again how many events fit.
                onSettled={() => { setStill(true); cal()?.updateSize(); }}
                month={<Swipe key={view} className="h-full" onGo={turn} onSwipe={onSwipe}>{grid}</Swipe>}>
                <PickedDay key={paneDay} day={paneDay} today={today} events={shown} dues={due} {...tools} onNew={mayAdd ? () => newOn(paneDay) : undefined} onBlock={mayBlock ? () => setBlock({ start: { from: paneDay, to: paneDay } }) : undefined} />
              </MonthSplit>
            ) : <Swipe key={view} className="min-h-0 flex-1" onGo={turn} onSwipe={onSwipe}>{grid}</Swipe>
          )}
        </AppFrame>
        {lookOpen && <OutLookMenu looks={looks} narrow={narrow} lead={ctx.me.role === "lead"} team={ctx.teamOutLooks} onChange={setLooks} onClose={() => setLookOpen(false)} />}
        {pops}
      </>
    );
  }

  return (
    <div>
      {isNew ? (
        <>
          <PageHead title={title} sub={<p className="hidden md:block">{side ? "Click a day or an event to see its details and who's coming." : "Click a day to add an event, or an event to see who's coming."} Press ✓ on an event to change your answer.</p>} actions={<>{blockButton}{newButton}</>} />
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            {groupFilter}
            <span className="flex flex-wrap items-center gap-2">{paneButton}{outMenu}
            <Seg label="Calendar size" active={size} onPick={(k) => changeSize(k as CalSize)} items={CAL_SIZES.map((s) => ({ key: s.value, label: s.label }))} />
            </span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-[color:var(--t-muted)]">{zoneNote}</div>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            {groupFilter}
            <span className="flex gap-2">{blockButton}{newButton}</span>
          </div>
          <div className={`mt-2 flex flex-wrap items-center gap-3 text-xs ${muted}`}>
            <span className="flex items-center gap-1" role="group" aria-label="Calendar size">
              Size:
              {CAL_SIZES.map((sz) => (
                <button
                  key={sz.value}
                  type="button"
                  onClick={() => changeSize(sz.value)}
                  aria-pressed={size === sz.value}
                  className={`rounded px-1.5 py-0.5 ${
                    size === sz.value
                      ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]"
                      : "underline hover:text-[color:var(--p-accent)]"
                  }`}
                >
                  {sz.label}
                </button>
              ))}
            </span>
            {outMenu}
            {paneButton}
            {zoneNote}
          </div>
        </>
      )}

      <InstallNudge />
      {notices}

      <div className="mt-4 flex items-stretch gap-4">
        <div ref={gridBox} className="min-w-0 flex-1">{grid}</div>
        {paneOn && (
          <SidePane width={paneW} day={sideDay} today={today} events={shown} dues={[...dues.training, ...dues.tasks, ...dues.pays]} event={side && eventPanel} onBack={() => setPanel(null)}
            att={outs.style === "off" && !outs.mine ? null : att} who={who} zone={displayZone} viewOnly={ctx.viewOnly} onStatus={openStatus}
            onOpen={(e) => setPanel({ eventId: e.eventId, occurrence: e.occurrence })}
            onNew={canCreate ? newOn : undefined} onBlock={att && !ctx.viewOnly ? (day) => setBlock({ start: { from: day, to: day } }) : undefined} />
        )}
      </div>
      {pops}
    </div>
  );
}
