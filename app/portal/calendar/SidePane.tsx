"use client";
// The panel on the right of the calendar on a computer: blank until a day or an event is clicked, then its details.
import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { DayRows, onDay, type DayTools, type DueItem } from "@/app/calendar-app/AppFrame";
import { CAL_PANE_W_COOKIE } from "@/lib/calendar/look";
import { longDay } from "@/lib/calendar/attendance";
import type { GridEvent } from "@/lib/calendar/types";
import { NamesPicker, PersonRow } from "./WhosOut";
import { btnCta, btnGhost, card, muted } from "./styles";

/** How wide the window has to be for the panel. SIDE_CLS is the same width for Tailwind. */
export const SIDE_QUERY = "(min-width: 1200px)";
const SIDE_CLS = "hidden min-[1200px]:block";

/** The panel's left edge: drag it, or use the arrow keys, to make the panel wider or narrower. Double-click for the usual width. */
function Edge({ width, onWidth }: { width: number | null; onWidth: (w: number | null) => void }) {
  const from = useRef<{ x: number; w: number } | null>(null);
  const now = useRef(width);
  const put = (el: Element, to: number) => {
    const most = el.parentElement!.parentElement!.clientWidth / 2;
    now.current = Math.round(Math.max(260, Math.min(to, most)));
    onWidth(now.current);
  };
  const keep = () => { document.cookie = `${CAL_PANE_W_COOKIE}=${now.current ?? ""}; path=/; max-age=${now.current ? 31536000 : 0}; samesite=lax`; };
  const wide = (el: Element) => el.parentElement!.getBoundingClientRect().width;
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    from.current = { x: e.clientX, w: wide(e.currentTarget) };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const up = () => { if (from.current && now.current !== null) keep(); from.current = null; };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const by = e.key === "ArrowLeft" ? 24 : e.key === "ArrowRight" ? -24 : 0;
    if (!by) return;
    e.preventDefault();
    put(e.currentTarget, wide(e.currentTarget) + by);
    keep();
  };
  return (
    <div role="separator" aria-orientation="vertical" aria-label="Width of the details panel" aria-valuenow={width ?? undefined} tabIndex={0} title="Drag to change the width. Double-click for the usual width."
      className="cal-pane-edge" onPointerDown={down} onPointerMove={(e) => { const f = from.current; if (f && e.clientX !== f.x) put(e.currentTarget, f.w + f.x - e.clientX); }} onPointerUp={up} onPointerCancel={up}
      onDoubleClick={() => { now.current = null; onWidth(null); keep(); }} onKeyDown={key}><span /></div>
  );
}

export default function SidePane({ day, today, events, dues, event, onBack, onNew, onBlock, width, ...tools }: DayTools & {
  /** How wide it was dragged on this device. */
  width: number | null;
  day: string | null; today: string; events: GridEvent[]; dues: DueItem[];
  /** The clicked event's details, shown instead of the day. */
  event: ReactNode; onBack: () => void; onNew?: (day: string) => void; onBlock?: (day: string) => void;
}) {
  const [w, setW] = useState(width);
  const list = day ? onDay(events, day) : [], due = dues.filter((t) => t.date === day), out = (day && tools.att?.out(day)) || [];
  return (
    <div className={`cal-pane-box ${SIDE_CLS}`} style={w ? { "--pane-w": `${w}px` } as CSSProperties : undefined}>
    <Edge width={w} onWidth={setW} />
    <aside aria-label="Details" className={`${card} cal-pane p-4`}>
      {event ? (
        <>
          <button type="button" onClick={onBack} className="mb-3 text-sm font-semibold text-[color:var(--p-accent)] underline-offset-2 hover:underline">‹ {day ? longDay(day) : "Close"}</button>
          {event}
        </>
      ) : day ? (
        <section aria-label={longDay(day)} className="grid content-start gap-3">
          <h2 aria-live="polite" className="mb-0! font-display text-xl font-extrabold leading-tight text-[color:var(--p-text)]">{day === today ? "Today, " : ""}{longDay(day)}</h2>
          {list.some((e) => tools.att?.asks(e)) && <NamesPicker />}
          {list.length + due.length > 0 ? <DayRows day={day} events={list} dues={due} full {...tools} /> : <p className={`mb-0! text-sm ${muted}`}>Nothing on this day.</p>}
          {out.length > 0 && (
            <div>
              <h3 className="font-[family-name:var(--font-body)]! mb-1.5! text-xs font-bold text-[color:var(--p-text)]">{out.length} out</h3>
              <ul className="grid grid-cols-2 gap-x-3 gap-y-2">{out.map((p) => <PersonRow key={p.id} p={p} />)}</ul>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {onNew && <button type="button" className={btnCta} onClick={() => onNew(day)}>+ New event</button>}
            {onBlock && day >= today && <button type="button" className={btnGhost} onClick={() => onBlock(day)}>I&apos;m out this day</button>}
          </div>
        </section>
      ) : (
        <p className={`mb-0! grid min-h-56 place-items-center px-6 text-center text-sm ${muted}`}>Click a day or an event to see its details here.</p>
      )}
    </aside>
    </div>
  );
}
