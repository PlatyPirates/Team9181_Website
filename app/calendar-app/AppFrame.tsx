"use client";
// The Calendar app's screen: one bar on top, the calendar, the picked day's events, the views along the bottom, and a + button.
import { useEffect, useRef, useState, type ReactNode, type TouchEvent } from "react";
import { DateTime } from "luxon";
import { Seg, barCls, slot, slotLabel } from "@/components/portal/look";
import { longDay, ymd, type Attendance } from "@/lib/calendar/attendance";
import type { CalendarContext, GridEvent } from "@/lib/calendar/types";
import { dropKept } from "@/lib/calendar/kept";
import { createClient } from "@/utils/supabase/client";
import PortalThemeToggle from "@/components/PortalThemeToggle";
import Pop, { PopHead, spotOf, type Spot } from "@/app/portal/calendar/Pop";
import { PersonRow, STATUS_TEXT, StatusIcon, Totals } from "@/app/portal/calendar/WhosOut";
import { muted } from "@/app/portal/calendar/styles";
import { InstallStrip, useCanInstall, askInstall } from "./Install";
import type { CalStore } from "./store";
import { pickAppTheme, useAppTheme } from "./theme";

export type AppView = "month" | "week" | "day" | "agenda";
export interface DueItem { id: string; title: string; date: string; url: string; color: string }

const P = (d: ReactNode) => <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">{d}</svg>;
const VIEWS: { key: AppView; label: string; icon: ReactNode }[] = [
  { key: "month", label: "Month", icon: P(<><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M4 15h16M9.3 10v10M14.7 10v10" /></>) },
  { key: "week", label: "Week", icon: P(<><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M8 5v15M12 5v15M16 5v15" /></>) },
  { key: "day", label: "Day", icon: P(<><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16" /></>) },
  { key: "agenda", label: "Agenda", icon: P(<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />) },
];
const iconBtn = "grid size-10 shrink-0 place-items-center rounded-full text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)]";

export interface DayTools { att: Attendance | null; who: string; zone: string; viewOnly: boolean; onOpen: (e: GridEvent) => void; onStatus: (e: GridEvent, spot: Spot) => void }

/** One day's events, big enough to tap, with my answer on each. */
export function DayRows({ day, events, dues, att, who, zone, viewOnly, onOpen, onStatus }: DayTools & { day: string; events: GridEvent[]; dues: DueItem[] }) {
  const time = (iso: string) => DateTime.fromISO(iso).setZone(zone).toFormat("h:mm a");
  const row = "flex min-h-[52px] items-center gap-1 rounded-xl border-l-4 bg-[color:var(--p-hint-bg)] pr-1";
  return (
    <ul className="grid grid-cols-1 gap-1.5">
      {events.map((e) => {
        const asks = att?.asks(e) ? att : null;
        const st = asks?.status(who, e);
        const starts = ymd(e.start) === day, ends = ymd(Date.parse(e.end) - 1) === day;
        return (
          <li key={`${e.eventId}|${e.occurrence}`} className={row} style={{ borderColor: e.color }}>
            <button type="button" onClick={() => onOpen(e)} className="flex min-w-0 flex-1 items-start gap-3 px-2.5 py-2 text-left">
              <span className={`w-[4.1rem] shrink-0 pt-px text-xs leading-[1.45] ${muted}`}>{e.allDay || (!starts && !ends) ? "All day" : <>{starts ? time(e.start) : "until"}<br />{ends ? time(e.end) : "on"}</>}</span>
              <span className="min-w-0 flex-1">
                <b className="block break-words text-[15px] leading-tight text-[color:var(--p-text)]">{e.status === "pending" ? "Pending: " : ""}{e.title}</b>
                {e.location && <span className={`block truncate text-xs ${muted}`}>{e.location}</span>}
                {asks && <span className="mt-1 block"><Totals sum={asks.summary(e)} /></span>}
              </span>
            </button>
            {st && (viewOnly
              ? <span className="grid size-11 shrink-0 place-items-center" title={`You: ${STATUS_TEXT[st.is]}`}><StatusIcon status={st} size={24} /></span>
              : <button type="button" onClick={(x) => onStatus(e, spotOf(x.currentTarget))} aria-label={`Change my answer for ${e.title}. Now: ${STATUS_TEXT[st.is]}`} className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-[color:var(--p-surface)]"><StatusIcon status={st} size={26} /></button>)}
          </li>
        );
      })}
      {dues.map((t) => (
        <li key={t.id} className={row} style={{ borderColor: t.color }}>
          <a href={t.url} className="flex min-w-0 flex-1 gap-3 px-2.5 py-2 no-underline"><span className={`w-[4.1rem] shrink-0 pt-px text-xs ${muted}`}>Due</span><b className="min-w-0 flex-1 break-words text-[15px] leading-tight text-[color:var(--p-text)]">{t.title}</b></a>
        </li>
      ))}
    </ul>
  );
}

const onDay = (events: GridEvent[], day: string) => events.filter((e) => ymd(e.start) <= day && ymd(Date.parse(e.end) - 1) >= day).sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start));

/** Under the month (beside it on a wide screen): the picked day. */
export function PickedDay({ day, today, events, dues, onNew, onBlock, ...tools }: DayTools & { day: string; today: string; events: GridEvent[]; dues: DueItem[]; onNew?: () => void; onBlock?: () => void }) {
  const list = onDay(events, day), due = dues.filter((t) => t.date === day), out = tools.att?.out(day) ?? [];
  return (
    <section aria-label={longDay(day)} className="grid content-start gap-2.5 p-3 pb-24">
      <h2 aria-live="polite" className="mb-0! font-display text-lg font-extrabold leading-tight text-[color:var(--p-text)]">{day === today ? "Today, " : ""}{longDay(day)}</h2>
      {list.length + due.length > 0
        ? <DayRows day={day} events={list} dues={due} {...tools} />
        : <p className={`mb-0! text-sm ${muted}`}>Nothing on this day.{onNew && <> <button type="button" onClick={onNew} className="font-semibold text-[color:var(--p-accent)] underline underline-offset-2">Add an event</button></>}</p>}
      {out.length > 0 && (
        <div>
          <h3 className="font-[family-name:var(--font-body)]! mb-1.5! mt-1 text-xs font-bold text-[color:var(--p-text)]">{out.length} out</h3>
          <ul className="grid grid-cols-2 gap-x-3 gap-y-2">{out.map((p) => <PersonRow key={p.id} p={p} />)}</ul>
        </div>
      )}
      {onBlock && day >= today && <button type="button" onClick={onBlock} className="justify-self-start text-sm font-semibold text-[color:var(--p-accent)] underline underline-offset-2">I&apos;m out this day</button>}
    </section>
  );
}

/** Holds the picked day. Pull it down from its top, or press the handle, to put it away. */
export function DayPane({ onHide, children }: { onHide: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const hide = useRef(onHide);
  useEffect(() => { hide.current = onHide; });
  useEffect(() => {
    const el = box.current!;
    let s: { x: number; y: number; dy: number; at: number; on: boolean | null } | null = null;
    // Beside the month (a wide or sideways screen) there's nothing to pull down to.
    const beside = () => window.matchMedia("(min-width: 1024px), (max-height: 500px)").matches;
    const start = (e: globalThis.TouchEvent) => { s = e.touches.length === 1 && el.scrollTop <= 0 && !beside() ? { x: e.touches[0].clientX, y: e.touches[0].clientY, dy: 0, at: e.timeStamp, on: null } : null; };
    const move = (e: globalThis.TouchEvent) => {
      if (!s) return;
      const dx = e.touches[0].clientX - s.x, dy = e.touches[0].clientY - s.y;
      if (s.on === null && Math.hypot(dx, dy) > 6) s.on = dy > Math.abs(dx);
      if (!s.on) return;
      if (e.cancelable) e.preventDefault(); // or the phone scrolls, or reloads the page
      s.dy = Math.max(0, dy);
      el.style.transform = `translateY(${s.dy}px)`;
    };
    const end = async (e: globalThis.TouchEvent) => {
      const was = s;
      s = null;
      if (!was?.on) return;
      const away = e.type === "touchend" && (was.dy > Math.min(90, el.offsetHeight / 3) || (was.dy > 30 && was.dy / Math.max(1, e.timeStamp - was.at) > 0.5));
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.style.transform = "";
      const slide = el.animate([{ transform: `translateY(${was.dy}px)` }, { transform: `translateY(${away ? el.offsetHeight : 0}px)` }], { duration: calm ? 0 : 150, easing: "ease-out", fill: "forwards" });
      await slide.finished.catch(() => {});
      if (away) hide.current(); else slide.cancel();
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => { el.removeEventListener("touchstart", start); el.removeEventListener("touchmove", move); el.removeEventListener("touchend", end); el.removeEventListener("touchcancel", end); };
  }, []);
  return (
    <div ref={box} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] lg:w-[23rem] lg:flex-none lg:border-l lg:border-t-0 [@media(max-height:500px)]:border-l [@media(max-height:500px)]:border-t-0">
      <button type="button" onClick={onHide} aria-label="Hide the day's details" title="Hide" className="group sticky top-0 z-10 -mb-2 grid h-6 w-full place-items-center bg-[color:var(--p-surface)]">
        <span className="h-1 w-10 rounded-full bg-[color:var(--p-border-strong)] group-hover:bg-[color:var(--p-accent)]" />
      </button>
      {children}
    </div>
  );
}

/** What's coming up, day by day. */
export function Agenda({ from, days, today, events, dues, ...tools }: DayTools & { from: string; days: number; today: string; events: GridEvent[]; dues: DueItem[] }) {
  const first = DateTime.fromISO(from, { zone: "utc" });
  const list = Array.from({ length: days }, (_, i) => first.plus({ days: i }).toFormat("yyyy-MM-dd"))
    .map((day) => ({ day, events: onDay(events, day), dues: dues.filter((t) => t.date === day) })).filter((d) => d.events.length + d.dues.length > 0);
  return (
    <div className="mx-auto grid w-full max-w-3xl content-start gap-4 p-3 pb-24">
      {list.length === 0 && <p className={`py-8 text-center text-sm ${muted}`}>Nothing here yet.</p>}
      {list.map((d) => (
        <section key={d.day} aria-label={longDay(d.day)}>
          <h2 className="mb-1.5! font-display text-base font-extrabold leading-tight text-[color:var(--p-text)]">{d.day === today ? "Today, " : ""}{longDay(d.day)}</h2>
          <DayRows day={d.day} events={d.events} dues={d.dues} {...tools} />
        </section>
      ))}
    </div>
  );
}

/** Follows the finger, then slides to the next or last month, week or day. */
export function Swipe({ onGo, children, className }: { onGo: (by: 1 | -1) => void; children: ReactNode; className: string }) {
  const box = useRef<HTMLDivElement>(null);
  const t = useRef<{ x: number; y: number; dx: number; on: boolean | null } | null>(null);
  const busy = useRef(false);
  const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const slide = (from: number, to: number, ms: number) => box.current!.animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }], { duration: calm() ? 0 : ms, easing: "ease-out", fill: "forwards" });

  const start = (e: TouchEvent) => { t.current = e.touches.length === 1 && !busy.current ? { x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, on: null } : null; };
  const move = (e: TouchEvent) => {
    const s = t.current;
    if (!s || !box.current) return;
    s.dx = e.touches[0].clientX - s.x;
    const dy = e.touches[0].clientY - s.y;
    if (s.on === null && Math.hypot(s.dx, dy) > 10) s.on = Math.abs(s.dx) > Math.abs(dy) * 1.3;
    if (s.on && !calm()) box.current.style.transform = `translateX(${s.dx}px)`;
  };
  const end = async () => {
    const s = t.current, el = box.current;
    t.current = null;
    if (!s?.on || !el) return;
    const w = el.offsetWidth, by = s.dx < 0 ? 1 : -1;
    busy.current = true;
    el.style.transform = "";
    try {
      if (Math.abs(s.dx) < Math.min(70, w / 5)) { const a = slide(s.dx, 0, 160); await a.finished; a.cancel(); return; }
      const out = slide(s.dx, -by * w, 130);
      await out.finished;
      onGo(by);
      const back = slide(by * w, 0, 190);
      out.cancel();
      await back.finished;
      back.cancel();
    } catch { /* it was taken off the screen */ } finally { busy.current = false; }
  };
  const drop = () => { t.current = null; if (box.current) box.current.style.transform = ""; };
  return <div className={`overflow-hidden ${className}`}><div ref={box} className="h-full touch-pan-y" onTouchStart={start} onTouchMove={move} onTouchEnd={() => void end()} onTouchCancel={drop}>{children}</div></div>;
}

export default function AppFrame({ ctx, store, title, at, view, onView, onGo, onToday, onDate, groups, onNew, onBlock, onLook, zone, children }: {
  ctx: CalendarContext; store: CalStore; title: string; /** The day it's at, for the date picker. */ at: string; view: AppView; onView: (v: AppView) => void;
  onGo: (by: 1 | -1) => void; onToday: () => void; onDate: (day: string) => void;
  groups: { id: string; name: string; on: boolean; toggle: () => void }[];
  onNew?: () => void; onBlock?: () => void; /** Who's out: looks and sizes. */ onLook?: () => void;
  zone: { label: string; other: string; swap: () => void } | null;
  children: ReactNode;
}) {
  const [menu, setMenu] = useState(false);
  const [add, setAdd] = useState<Spot | null>(null);
  const [now] = useState(() => DateTime.now());
  const picker = useRef<HTMLInputElement>(null);
  const theme = useAppTheme();
  const canInstall = useCanInstall();
  const link = "flex min-h-11 w-full items-center rounded-lg px-2 text-left text-[15px] font-semibold text-[color:var(--p-accent)]! no-underline hover:bg-[color:var(--p-hint-bg)]";
  const part = "font-[family-name:var(--font-body)]! mb-1! mt-4 text-xs font-bold uppercase tracking-[0.06em] text-[color:var(--p-text-muted)]";
  const say = (fn: () => void) => () => { setMenu(false); setAdd(null); fn(); };
  useEffect(() => {
    if (!menu) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [menu]);
  const signOut = async () => {
    await createClient().auth.signOut({ scope: "local" }).catch(() => {});
    dropKept();
    window.location.replace("/calendar-app");
  };

  return (
    <div data-cal-look="new" className="portal-surface fixed inset-0 flex flex-col overflow-hidden overscroll-none bg-[color:var(--p-surface)] pt-[env(safe-area-inset-top)] text-[color:var(--p-text)]">
      <header className="flex shrink-0 items-center gap-0.5 border-b border-[color:var(--p-border)] px-1.5 py-1.5 sm:gap-1.5 sm:px-3">
        <button type="button" className={iconBtn} aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(true)}>{P(<path d="M4 7h16M4 12h16M4 17h16" />)}</button>
        <div className="relative min-w-0 flex-1 rounded-lg focus-within:outline-2 focus-within:outline-[color:var(--p-accent)] sm:flex-none">
          <h1 className="mb-0! truncate px-1 font-display text-[19px] font-extrabold leading-10 text-[color:var(--p-text)]! min-[390px]:text-[21px]">{title}</h1>
          {/* Tap the title to jump to a date, with the phone's own date picker. */}
          <input ref={picker} type="date" value={at} aria-label="Go to a date" onClick={() => { try { picker.current?.showPicker(); } catch { /* it opens by itself */ } }} onChange={(e) => e.target.value && onDate(e.target.value)}
            className="absolute inset-0 size-full cursor-pointer opacity-0" />
        </div>
        {store.offline && <span role="status" className="shrink-0 rounded-full bg-[color:var(--p-hint-bg)] px-2 py-0.5 text-[11px] font-bold text-[color:var(--p-text)]">Offline</span>}
        <button type="button" className={`${iconBtn} w-8!`} aria-label="Back" onClick={() => onGo(-1)}>{P(<path d="m15 5-7 7 7 7" />)}</button>
        <button type="button" className={`${iconBtn} w-8!`} aria-label="Forward" onClick={() => onGo(1)}>{P(<path d="m9 5 7 7-7 7" />)}</button>
        <button type="button" className={iconBtn} aria-label="Today" title="Today" onClick={onToday}>
          <span className="grid size-6 place-items-center rounded-md border-2 border-current text-[11px] font-bold leading-none">{now.setZone("America/Chicago").day}</span>
        </button>
        <div className="ml-auto hidden md:block [@media(max-height:500px)]:block"><Seg label="View" active={view} onPick={(k) => onView(k as AppView)} items={VIEWS} /></div>
      </header>

      <div className="relative flex min-h-0 flex-1 flex-col">
        {children}
        {(onNew || onBlock) && !store.offline && (
          <button type="button" aria-label={onNew ? "Add an event or time away" : "I'll be out"} onClick={(e) => (onNew && onBlock ? setAdd(spotOf(e.currentTarget)) : (onNew ?? onBlock)!())}
            className="absolute bottom-4 right-4 z-30 grid size-14 place-items-center rounded-2xl bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)] shadow-lg hover:bg-[color:var(--p-cta-hover-bg)] active:scale-95">
            <svg aria-hidden width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
          </button>
        )}
      </div>

      <InstallStrip />
      <nav aria-label="View" className={`${barCls} static! grid-cols-4 shrink-0 [@media(max-height:500px)]:hidden`}>
        {VIEWS.map((v) => <button key={v.key} type="button" aria-current={view === v.key ? "page" : undefined} onClick={() => onView(v.key)} className={slot}>{v.icon}<span className={slotLabel(view === v.key)}>{v.label}</span></button>)}
      </nav>

      {add && (
        <Pop spot={add} label="Add" onClose={() => setAdd(null)} width={260}>
          <PopHead title="Add" onClose={() => setAdd(null)} />
          <div className="grid">
            <button type="button" className={link} onClick={say(onNew!)}>New event</button>
            <button type="button" className={link} onClick={say(onBlock!)}>I&apos;ll be out</button>
          </div>
        </Pop>
      )}

      {menu && (
        <div className="fixed inset-0 z-50 bg-black/40" onClick={() => setMenu(false)}>
          <aside role="dialog" aria-modal="true" aria-label="Menu" onClick={(e) => e.stopPropagation()}
            className="cal-app-menu portal-surface flex h-full w-[min(20rem,86vw)] flex-col overflow-y-auto border-r border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-[calc(0.75rem+env(safe-area-inset-top))] shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <b className="min-w-0 truncate font-display text-lg">{ctx.me.full_name || ctx.me.username}</b>
              <button type="button" autoFocus onClick={() => setMenu(false)} aria-label="Close" className="-mr-2 grid size-11 place-items-center text-2xl leading-none text-[color:var(--p-text-muted)]">×</button>
            </div>
            {groups.length > 0 && <h2 className={part}>Show events for</h2>}
            {groups.map((g) => (
              <label key={g.id} className="flex min-h-10 cursor-pointer items-center gap-3 rounded-lg px-2 text-[15px] hover:bg-[color:var(--p-hint-bg)]">
                <input type="checkbox" checked={g.on} onChange={g.toggle} className="size-5 accent-[color:var(--p-cta-bg)]" />{g.name}
              </label>
            ))}
            <h2 className={part}>Look</h2>
            {onLook && <button type="button" className={link} onClick={say(onLook)}>Who&apos;s out: look and size</button>}
            <div className="flex min-h-11 items-center justify-between gap-2 px-2 text-[15px]">Theme <PortalThemeToggle current={theme} onPick={pickAppTheme} /></div>
            {zone && <p className={`mb-0! px-2 text-sm ${muted}`}>Times are in {zone.label}. <button type="button" onClick={zone.swap} className="font-semibold text-[color:var(--p-accent)] underline">{zone.other}</button></p>}
            <h2 className={part}>More</h2>
            {ctx.perms.includes("approve_requests") && <a className={link} href="/portal/calendar/requests">Event requests</a>}
            <a className={link} href="/portal/calendar/settings">Reminders, Google sync and settings</a>
            <a className={link} href="/portal">Open the team portal</a>
            {canInstall && <button type="button" className={link} onClick={say(askInstall)}>Install the app</button>}
            <button type="button" className={link} onClick={() => void signOut()}>Sign out</button>
            <p className={`mb-0! mt-auto flex items-center justify-between gap-2 px-2 pt-4 text-xs ${muted}`}>
              <span>{store.busy ? "Updating…" : store.at ? `${store.offline ? "Offline. Last updated" : "Updated"} ${DateTime.fromMillis(store.at).toFormat(DateTime.fromMillis(store.at).hasSame(DateTime.now(), "day") ? "h:mm a" : "MMM d, h:mm a")}` : "Not loaded yet"}</span>
              <button type="button" disabled={store.busy} onClick={() => void store.reload()} className="min-h-9 font-semibold text-[color:var(--p-accent)] underline">Refresh</button>
            </p>
          </aside>
        </div>
      )}
    </div>
  );
}
