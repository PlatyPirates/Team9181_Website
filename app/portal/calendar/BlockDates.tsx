"use client";
import { useMemo, useState } from "react";
import { DateTime } from "luxon";
import { clock, span, ymd, type Attendance } from "@/lib/calendar/attendance";
import type { CalendarContext } from "@/lib/calendar/types";
import Pop, { PopHead } from "./Pop";
import { ShareNote } from "./StatusPicker";
import { answerers, blockDates, shareNote, unblock } from "./useAttendance";
import { btnCta, inputBase, muted } from "./styles";

type Kind = "away" | "late" | "early";
const KINDS: { k: Kind; label: string }[] = [{ k: "away", label: "All day" }, { k: "early", label: "Out from" }, { k: "late", label: "Out until" }];

/** Tap the first day, tap the last day, save. */
export default function BlockDates({ ctx, att, start, person, onClose, onSaved, onNewEvent }: {
  ctx: CalendarContext; att: Attendance | null; start: { from: string; to: string } | null; person: string;
  onClose: () => void; onSaved: (msg: string) => void; /** Dragging over days can also mean a new event. */ onNewEvent?: () => void;
}) {
  const [today] = useState(() => ymd(Date.now()));
  const [who, setWho] = useState(person);
  const [from, setFrom] = useState<string | null>(start ? (start.from < today ? today : start.from) : null);
  const [to, setTo] = useState<string | null>(start && start.to > start.from ? start.to : null);
  const [month, setMonth] = useState((from ?? today).slice(0, 7));
  const [kind, setKind] = useState<Kind>("away");
  const [time, setTime] = useState("14:00");
  const [note, setNote] = useState("");
  const [share, setShare] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mine = useMemo(() => att?.blocks(who, today) ?? [], [att, who, today]);

  const first = DateTime.fromISO(`${month}-01`, { zone: "utc" });
  const cells = Array.from({ length: Math.ceil(((first.weekday % 7) + first.daysInMonth!) / 7) * 7 }, (_, i) => first.plus({ days: i - (first.weekday % 7) }).toFormat("yyyy-MM-dd"));
  const last = to ?? from;
  const pick = (d: string) => {
    if (!from || to || d < from) { setFrom(d); setTo(null); }
    else setTo(d);
  };
  const act = async (fn: () => Promise<string | null>, msg: string, close = false) => {
    setBusy(true);
    setError(null);
    const err = await fn();
    setBusy(false);
    if (err) return setError(err);
    onSaved(msg);
    if (close) onClose();
  };
  const people = answerers(ctx);
  const arrow = "grid size-10 place-items-center rounded-lg text-xl text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)] disabled:opacity-30";

  return (
    <Pop spot={null} label="Block out dates" onClose={onClose} width={380}>
      <PopHead title="Block out dates" sub={!from ? "Tap the first day you're out." : !to ? "Now tap the last day, or save just this one." : "Tap a day to start over."} onClose={onClose} />
      {people.length > 1 && (
        <label className="flex items-center gap-2 text-sm">Who&apos;s out?
          <select value={who} onChange={(e) => setWho(e.target.value)} className={inputBase}>{people.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
        </label>
      )}
      <div>
        <div className="flex items-center justify-between">
          <button type="button" className={arrow} aria-label="Month before" disabled={month <= today.slice(0, 7)} onClick={() => setMonth(first.minus({ months: 1 }).toFormat("yyyy-MM"))}>‹</button>
          <b aria-live="polite" className="text-sm text-[color:var(--p-text)]">{first.toFormat("MMMM yyyy")}</b>
          <button type="button" className={arrow} aria-label="Next month" onClick={() => setMonth(first.plus({ months: 1 }).toFormat("yyyy-MM"))}>›</button>
        </div>
        <div className="grid grid-cols-7 text-center">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <span key={d} className={`pb-1 text-[11px] font-semibold ${muted}`}>{d}</span>)}
          {cells.map((d) => {
            const on = Boolean(from && last && d >= from && d <= last);
            const edge = d === from || d === last;
            const had = mine.some((r) => r.from! <= d && r.to! >= d);
            return (
              <button key={d} type="button" disabled={d < today} aria-pressed={on} aria-label={`${DateTime.fromISO(d).toFormat("cccc, MMMM d")}${had ? ", already blocked out" : ""}`} onClick={() => pick(d)}
                className={`relative h-10 text-sm disabled:opacity-30 ${d.slice(0, 7) === month ? "" : "opacity-60"} ${on ? "bg-[color:var(--p-hint-bg)]" : ""} ${d === from ? "rounded-l-lg" : ""} ${d === last ? "rounded-r-lg" : ""}`}>
                <span className={`mx-auto grid size-9 place-items-center rounded-lg ${edge ? "bg-[color:var(--p-cta-bg)] font-bold text-[color:var(--p-cta-text)]" : "text-[color:var(--p-text)] hover:bg-[color:var(--p-hint-bg)]"}`}>{Number(d.slice(8))}</span>
                {had && <span aria-hidden className="out-band absolute inset-x-1.5 bottom-0 h-[3px]" />}
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {KINDS.map((k) => (
          <button key={k.k} type="button" aria-pressed={kind === k.k} onClick={() => setKind(k.k)}
            className={`min-h-9 rounded-full border px-3 py-1 text-xs font-semibold text-[color:var(--p-text)] ${kind === k.k ? "border-[color:var(--p-accent)] bg-[color:var(--p-hint-bg)]" : "border-[color:var(--p-border-strong)]"}`}>{k.label}</button>
        ))}
        {kind !== "away" && <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label={kind === "early" ? "Out from" : "Out until"} className={inputBase} />}
      </div>
      <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Note (optional)" aria-label="Note" className={`${inputBase} w-full`} />
      {note.trim() && <ShareNote checked={share} onChange={setShare} />}
      {error && <p role="alert" className="text-sm text-[color:var(--p-error-text)]">{error}</p>}
      <button type="button" className={`${btnCta} min-h-11`} disabled={busy || !from || (kind !== "away" && !time)}
        onClick={() => void act(() => blockDates(who, from!, last!, kind, kind === "away" ? null : time, note, share), `Blocked out ${span(from!, last!)}.`, true)}>
        {from ? `I'm out ${span(from, last!)}${kind === "early" ? ` from ${time ? clock(time) : ""}` : kind === "late" ? ` until ${time ? clock(time) : ""}` : ""}`.replace("I'm", who === ctx.me.id ? "I'm" : "They're") : "Pick a day"}
      </button>
      {onNewEvent && <button type="button" onClick={onNewEvent} className="text-sm font-semibold text-[color:var(--p-accent)] underline underline-offset-2">Add an event here instead</button>}
      {mine.length > 0 && (
        <div className="border-t border-[color:var(--p-border)] pt-2">
          <h4 className="font-[family-name:var(--font-body)]! mb-1 text-xs font-bold text-[color:var(--p-text)]">Already blocked out</h4>
          <ul className="grid gap-0.5 text-sm">
            {mine.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2">
                <span className="min-w-0 flex-1 truncate">{span(r.from!, r.to!)}{r.at ? `, ${r.kind === "late" ? "until" : "from"} ${clock(r.at)}` : ""}{r.kind === "online" ? ", online" : ""}{r.note ? ` · ${r.note}` : ""}</span>
                {r.note && <button type="button" disabled={busy} aria-label={`${r.shared ? "Hide" : "Share"} the note for ${span(r.from!, r.to!)}`} onClick={() => void act(() => shareNote(r.id, !r.shared), r.shared ? "Only mentors and Leads can see that note now." : "The team can see that note now.")} className="min-h-9 shrink-0 px-2 text-xs font-semibold text-[color:var(--p-accent)] underline">{r.shared ? "Hide note" : "Share note"}</button>}
                <button type="button" disabled={busy} aria-label={`Remove ${span(r.from!, r.to!)}`} onClick={() => void act(() => unblock(r.id), `${span(r.from!, r.to!)} is open again.`)} className="min-h-9 px-2 text-xs font-semibold text-[color:var(--p-accent)] underline">Remove</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Pop>
  );
}
