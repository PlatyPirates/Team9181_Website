"use client";
import { useCallback, useMemo, useRef, useState, useTransition } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import listPlugin from "@fullcalendar/list";
import interactionPlugin, { type DateClickArg } from "@fullcalendar/interaction";
import luxonPlugin from "@fullcalendar/luxon3";
import type { EventClickArg, EventInput as FcEvent, EventSourceFuncArg } from "@fullcalendar/core";
import CalendarEventBox, { calDayHeader, calMoreLink } from "@/components/CalendarEventBox";
import useNarrowScreen from "@/components/useNarrowScreen";
import { DateTime } from "luxon";
import { CAL_SIZES, CAL_TZ, passesGroupFilter, type CalSize, type CalendarContext, type GridEvent } from "@/lib/calendar/types";
import { taskHref, todayCT } from "@/lib/tasks";
import { createClient } from "@/utils/supabase/client";
import { savePrefs } from "./actions";
import EventPanel from "./EventPanel";
import EventForm, { type FormTarget } from "./EventForm";
import { Seg } from "@/components/portal/look";
import type { CalLook } from "@/lib/calendar/look";
import { PageHead } from "./CalendarShell";
import { btnCta, chip, hintBox, muted } from "./styles";

const browserZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || CAL_TZ;
  } catch {
    return CAL_TZ;
  }
};

export default function CalendarClient({ ctx, open = null, look, title }: { ctx: CalendarContext; open?: { eventId: string; occurrence: string } | null; look: CalLook; title: string }) {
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
  const [, startTransition] = useTransition();
  const narrow = useNarrowScreen();
  // Phones: month cells hold a few one-line pills, then "+N".
  const maxEvents = narrow ? (size === "compact" ? 2 : size === "large" ? 4 : 3) : 5;

  const zone = useMemo(() => browserZone(), []);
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
      const q = new URLSearchParams({ start: info.start.toISOString(), end: info.end.toISOString() });
      fetch(`/api/calendar/events?${q}`, { cache: "no-store" })
        .then(async (r) => {
          const json = await r.json();
          if (!r.ok) throw new Error(json.error || "Couldn't load events.");
          setLoadError(null);
          const list = (json.events as GridEvent[]).filter((e) =>
            // Team events follow the Show chips even when you made them; only
            // personal events of yours (or your student's) always show.
            passesGroupFilter(e.groupIds, myGroups, hidden, e.isPrivate && (viewerIds.has(e.createdBy ?? "") || viewerIds.has(e.onBehalfOf ?? ""))),
          );
          ok(list.map(toFc));
        })
        .catch((err: Error) => {
          setLoadError(err.message);
          fail(err);
        });
    },
    [hidden, myGroups, viewerIds, toFc],
  );

  // The member's own training due dates (Training app), as all-day items.
  const trainingDue = useCallback(
    (info: EventSourceFuncArg, ok: (ev: FcEvent[]) => void) => {
      const q = new URLSearchParams({ start: info.startStr.slice(0, 10), end: info.endStr.slice(0, 10) });
      fetch(`/api/training/due?${q}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : { items: [] }))
        .then((json: { items?: { id: string; title: string; date: string; url: string; overdue: boolean }[] }) => {
          ok((json.items ?? []).map((t) => {
            const color = t.overdue ? "#b91c1c" : "#b45309";
            return {
              id: `trn-${t.id}`, title: t.title, start: t.date, allDay: true,
              backgroundColor: color, borderColor: color, textColor: "#ffffff",
              classNames: ["cal-training"], extendedProps: { kind: "training", url: t.url, color },
            };
          }));
        })
        .catch(() => ok([]));
    },
    [],
  );
  // The member's own task due dates (Tasks app), straight from Supabase.
  const tasksDue = useCallback(
    async (info: EventSourceFuncArg, ok: (ev: FcEvent[]) => void) => {
      const { data } = await createClient().rpc("tsk_due", { p_from: info.startStr.slice(0, 10), p_to: info.endStr.slice(0, 10) });
      const today = todayCT();
      ok(((data ?? []) as { id: string; number: number; title: string; due_on: string }[]).map((t) => {
        const color = t.due_on < today ? "#b91c1c" : "#0e7490";
        return {
          id: `tsk-${t.id}`, title: `Task due: ${t.title}`, start: t.due_on, allDay: true,
          backgroundColor: color, borderColor: color, textColor: "#ffffff",
          classNames: ["cal-training"], extendedProps: { kind: "task", url: taskHref(t.number), color },
        };
      }));
    },
    [],
  );
  const sources = useMemo(() => [{ events }, { events: trainingDue }, { events: tasksDue }], [events, trainingDue, tasksDue]);

  const refresh = () => calRef.current?.getApi().refetchEvents();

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

  const onDateClick = (arg: DateClickArg) => {
    if (!canCreate) return;
    // Month view gives a day; the time grids give a time. Forms are in Central.
    if (arg.allDay) {
      setForm({ kind: "new", date: arg.dateStr.slice(0, 10), time: null });
      return;
    }
    const c = DateTime.fromISO(arg.dateStr, { setZone: true }).setZone(CAL_TZ);
    setForm({ kind: "new", date: c.toFormat("yyyy-MM-dd"), time: c.toFormat("HH:mm") });
  };

  const onEventClick = (arg: EventClickArg) => {
    if (["training", "task"].includes((arg.event.extendedProps as { kind?: string }).kind ?? "")) {
      window.location.assign((arg.event.extendedProps as { url: string }).url);
      return;
    }
    const e = arg.event.extendedProps as GridEvent;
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
    <button type="button" className={`${btnCta} shrink-0`} onClick={() => setForm({ kind: "new", date: DateTime.now().setZone(CAL_TZ).toFormat("yyyy-MM-dd"), time: null })}>
      + New event
    </button>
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

  return (
    <div>
      {isNew ? (
        <>
          <PageHead title={title} sub={<p className="hidden md:block">Click a day to add an event, or an event to RSVP and comment.</p>} actions={newButton} />
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            {groupFilter}
            <Seg label="Calendar size" active={size} onPick={(k) => changeSize(k as CalSize)} items={CAL_SIZES.map((s) => ({ key: s.value, label: s.label }))} />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-[color:var(--t-muted)]">{zoneNote}</div>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            {groupFilter}
            {newButton}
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
            {zoneNote}
          </div>
        </>
      )}

      {toast && <p className={`mt-3 ${hintBox}`} role="status">{toast}</p>}
      {draftId && (
        <div className={`mt-3 flex flex-wrap items-center gap-3 ${hintBox}`} role="status">
          <span>It&apos;s in Team Events as a draft. Fill in the rest there, then publish it.</span>
          <a href={`/portal/events/${draftId}/edit`} className={btnCta}>Finish the team event</a>
          <button type="button" className={`text-xs ${muted} underline`} onClick={() => setDraftId(null)}>Later</button>
        </div>
      )}
      {loadError && <p className="mt-3 text-sm text-[color:var(--p-error-text)]">{loadError}</p>}

      <div className={`cal-theme cal-ev-${ctx.eventStyle} cal-size-${size} portal-surface -mx-2 mt-4 rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-1.5 in-data-[cal-look=new]:rounded-[14px] in-data-[cal-look=new]:border-[color:var(--t-line)] sm:mx-0 sm:p-4`}>
        <FullCalendar
          ref={calRef}
          plugins={[dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin, luxonPlugin]}
          initialView="dayGridMonth"
          timeZone={displayZone}
          headerToolbar={{ left: "prev,next today", center: "title", right: "dayGridMonth,timeGridWeek,timeGridDay,listMonth" }}
          buttonText={{ today: "Today", month: "Month", week: "Week", day: "Day", list: "Agenda" }}
          height="auto"
          dayMaxEvents={maxEvents}
          moreLinkContent={calMoreLink(narrow)}
          dayHeaderContent={calDayHeader(narrow)}
          allDayText={narrow ? "all day" : "all-day"}
          eventDisplay="block"
          eventContent={CalendarEventBox}
          nowIndicator
          eventSources={sources}
          eventClick={onEventClick}
          dateClick={onDateClick}
          eventTimeFormat={{ hour: "numeric", minute: "2-digit", meridiem: "short" }}
          slotMinTime="06:00:00"
          scrollTime="15:00:00"
        />
      </div>

      {panel && (
        <EventPanel
          key={`${panel.eventId}|${panel.occurrence}`}
          ctx={ctx}
          eventId={panel.eventId}
          occurrence={panel.occurrence}
          zone={displayZone}
          onClose={() => setPanel(null)}
          onChanged={(msg) => {
            if (msg) {
              setToast(msg);
              setTimeout(() => setToast(null), 5000);
            }
            refresh();
          }}
          onEdit={(target) => {
            setPanel(null);
            setForm(target);
          }}
        />
      )}
      {form && <EventForm ctx={ctx} target={form} onClose={() => setForm(null)} onDone={done} />}
    </div>
  );
}
