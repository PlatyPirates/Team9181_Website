"use client";
// Day, start and end of one time entry. An end at or before the start is the next morning, so
// working past midnight is just a later time, with no second date to change.
import { useState } from "react";
import { addDays, duration, fromLocalInput, toLocalInput, ymdLabel, type HoursFormat } from "@/lib/attendance";
import { inputCls, muted } from "./kit";

export interface Times { day: string; from: string; to: string }

/** start and end come back as "YYYY-MM-DDTHH:mm" in Chicago, as saveEntry() takes them ("" when empty). */
export function useTimes(start: string | null | undefined, end: string | null | undefined) {
  const [touched, setTouched] = useState(false);
  const [t, put] = useState<Times>(() => {
    const a = toLocalInput(start), b = toLocalInput(end);
    return { day: a.slice(0, 10), from: a.slice(11), to: b.slice(11) };
  });
  const setT = (v: Times) => { setTouched(true); put(v); };
  const next = !!t.from && !!t.to && t.to <= t.from;
  const start2 = t.day && t.from ? `${t.day}T${t.from}` : "";
  const end2 = t.day && t.to ? `${next ? addDays(t.day, 1) : t.day}T${t.to}` : "";
  // Until they change something these are the entry's own times, however short or long it was.
  const from = touched ? start2 : toLocalInput(start), to = touched ? end2 : toLocalInput(end);
  return { t, setT, overnight: !!to && to.slice(0, 10) > from.slice(0, 10), start: from, end: to };
}

export function TimesFields({ times, open, fmt = "d2" }: {
  times: ReturnType<typeof useTimes>;
  /** Still running: the end may stay empty. */
  open?: boolean;
  fmt?: HoursFormat;
}) {
  const { t, setT, overnight, start, end } = times;
  const a = Date.parse(fromLocalInput(start) ?? ""), b = Date.parse(fromLocalInput(end) ?? "");
  const lab = "block text-sm font-semibold text-[color:var(--p-text)]";
  return (
    <div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <label className={`${lab} col-span-2 sm:col-span-1`}>Day it started
          <input type="date" required value={t.day} onChange={(e) => setT({ ...t, day: e.target.value })} className={`${inputCls} mt-1 font-normal`} />
        </label>
        <label className={lab}>Start
          <input type="time" required value={t.from} onChange={(e) => setT({ ...t, from: e.target.value })} className={`${inputCls} mt-1 font-normal`} />
        </label>
        <label className={lab}>End
          <input type="time" required={!open} value={t.to} onChange={(e) => setT({ ...t, to: e.target.value })} className={`${inputCls} mt-1 font-normal`} />
        </label>
      </div>
      <p className={`mt-1 text-xs ${muted}`} aria-live="polite">
        {b > a ? <>{duration(b - a, fmt)}{overnight && <> · ends {ymdLabel(end.slice(0, 10))}</>}</>
          : open && a ? "Leave End empty if you're still here."
          : "Worked past midnight? Just put the time you finished."}
      </p>
    </div>
  );
}

