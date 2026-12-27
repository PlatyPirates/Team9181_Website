"use client";
// Pieces the widgets are built from.
import Link from "next/link";
import type { ReactNode } from "react";
import { expandEvent } from "@/lib/calendar/recurrence";
import { amount, type EventsData } from "@/lib/dashboard";
import { useDash } from "./ctx";

export const dim = "text-[color:var(--p-text-muted)]";
/** Scrolls up and down without stealing a sideways swipe. */
export const scroll = "h-full min-h-0 overflow-y-auto touch-pan-y touch-pinch-zoom [scrollbar-width:thin]";
export const press = "rounded-lg border border-[color:var(--p-border-strong)] px-[0.8em] py-[0.45em] font-semibold text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)] disabled:opacity-50";
export const solid = "rounded-lg bg-[color:var(--p-cta-bg)] px-[0.9em] py-[0.45em] font-bold text-[color:var(--p-cta-text)] hover:bg-[color:var(--p-cta-hover-bg)] disabled:opacity-50";

/** Data for a source: still loading, not open to this person, or ready. */
export function useSource<T>(key: string | null): { v: T | null; wait: boolean } {
  const { data } = useDash();
  return { v: key && key in data ? (data[key] as T) : null, wait: !!key && !(key in data) };
}
export function Gate<T>({ of, empty, children }: { of: { v: T | null; wait: boolean }; empty?: string | false; children: (v: T) => ReactNode }) {
  if (of.wait) return <div className="grid gap-2 py-1" role="status" aria-label="Loading"><span className="h-[1em] w-4/5 animate-pulse rounded bg-[color:var(--p-hint-bg)]" /><span className="h-[1em] w-3/5 animate-pulse rounded bg-[color:var(--p-hint-bg)]" /></div>;
  if (of.v === null) return <p className={`m-0! ${dim}`}>This isn&apos;t open to you.</p>;
  if (empty) return <p className={`m-0! ${dim}`}>{empty}</p>;
  return children(of.v);
}

export function Rows({ children }: { children: ReactNode }) {
  return <ul className="m-0! divide-y divide-[color:var(--p-border)]">{children}</ul>;
}
export function Row({ href, title, note, late, right, dot }: { href?: string | null; title: string; note?: ReactNode; late?: boolean; right?: ReactNode; dot?: string }) {
  const body = (
    <>
      {dot && <span className="mt-[0.45em] size-[0.55em] shrink-0 rounded-full" style={{ background: dot }} aria-hidden />}
      <span className="min-w-0 flex-1"><span className="block break-words font-medium leading-snug [overflow-wrap:anywhere]">{title}</span>
        {note && <span className={`block text-[0.88em] ${late ? "font-semibold text-[color:var(--p-error-text)]" : dim}`}>{note}</span>}</span>
      {right}
    </>
  );
  const cls = "flex items-start gap-[0.6em] py-[0.45em]";
  return <li>{href ? <Link href={href} prefetch={false} className={`${cls} text-[color:var(--p-text)]! no-underline hover:underline`}>{body}</Link> : <div className={cls}>{body}</div>}</li>;
}

export interface Next { id: string; occ: string; title: string; start: string; end: string; allDay: boolean; location: string | null }
export function upcoming(d: EventsData, now: number, span = 45): Next[] {
  const from = new Date(now).toISOString(), to = new Date(now + span * 86400000).toISOString();
  return d.rows.flatMap((e) => {
    try { return expandEvent(e, d.ex.filter((x) => x.event_id === e.id), from, to); } catch { return []; }
  }).map((o) => ({ id: o.eventId, occ: o.occurrence, title: o.title, start: o.start, end: o.end, allDay: o.allDay, location: o.location }))
    .sort((a, b) => a.start.localeCompare(b.start));
}
export function Meter({ label, value, goal, color, money }: { label: string; value: number; goal: number; color?: string; money?: boolean }) {
  const pct = goal > 0 ? Math.min(100, (value / goal) * 100) : 0;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2"><span className="truncate font-medium">{label}</span><span className={`shrink-0 tabular-nums ${dim}`}>{amount(value, money)} of {amount(goal, money)}</span></div>
      <div className="mt-[0.25em] h-[0.65em] overflow-hidden rounded-full border border-[color:var(--p-border-strong)] bg-[color:var(--p-hint-bg)]" role="progressbar" aria-label={label} aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: color ?? "var(--p-cta-bg)" }} />
      </div>
    </div>
  );
}
