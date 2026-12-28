"use client";
import { useState } from "react";
import { DateTime } from "luxon";
import type { Answer, AskEvent, Status } from "@/lib/calendar/attendance";
import { CAL_TZ } from "@/lib/calendar/types";
import { StatusIcon } from "./WhosOut";
import { saveStatus } from "./useAttendance";
import { btnSmall, inputBase, muted } from "./styles";

const MAIN: { a: Answer; is: Status["is"]; label: string }[] = [
  { a: "yes", is: "yes", label: "Coming" }, { a: "away", is: "no", label: "Can't make it" }, { a: "maybe", is: "maybe", label: "Not sure" },
];
const PART: { a: "late" | "early" | "online"; label: string }[] = [{ a: "late", label: "Coming late" }, { a: "early", label: "Leaving early" }, { a: "online", label: "Joining online" }];

/** Notes are private unless this is ticked. */
export const ShareNote = (props: { defaultChecked?: boolean; checked?: boolean; onChange?: (on: boolean) => void }) => (
  <label className="flex items-start gap-2 text-sm text-[color:var(--p-text)]">
    <input type="checkbox" name="share" defaultChecked={props.defaultChecked} checked={props.checked} onChange={props.onChange && ((e) => props.onChange!(e.target.checked))} className="mt-0.5 size-4 shrink-0 accent-[color:var(--p-accent)]" />
    <span>Let the team see this note<span className={`block text-xs ${muted}`}>Otherwise only mentors and Leads can.</span></span>
  </label>
);

/** Change my answer for one event: one tap for the usual three, a time for late or early. */
export default function StatusPicker({ ev, who, whose, status, onSaved, onBlock, note: withNote = false }: {
  ev: AskEvent; who: string; /** "" for me, else my student's name. */ whose: string; status: Status; onSaved: (answer: Answer | null) => void; onBlock: () => void; note?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [time, setTime] = useState<"late" | "early" | null>(null);
  const clockAt = (iso: string, min: number) => DateTime.fromISO(iso).setZone(CAL_TZ).plus({ minutes: min }).toFormat("HH:mm");

  const save = async (answer: Answer | null, at?: string | null, note = status.note, share = status.shared) => {
    setBusy(true);
    setError(null);
    const err = await saveStatus(ev, who, answer, at, note, share);
    setBusy(false);
    if (err) return setError(err);
    setTime(null);
    onSaved(answer);
  };
  const isOut = status.answer !== null && !["yes", "maybe"].includes(status.answer);
  const name = whose ? `${whose} is` : "You're";

  return (
    <div className="grid gap-2.5">
      <div role="group" aria-label={whose ? `${whose}'s answer` : "Your answer"} className="grid grid-cols-3 gap-2">
        {MAIN.map((m) => {
          const on = status.is === m.is;
          return (
            <button key={m.a} type="button" disabled={busy} aria-pressed={on} onClick={() => void save(status.answer === m.a ? null : m.a)}
              className={`flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-xl border-2 px-1 py-2 text-center text-[13px] font-semibold leading-tight text-[color:var(--p-text)] disabled:opacity-60 ${on ? "border-[color:var(--p-accent)] bg-[color:var(--p-hint-bg)]" : "border-[color:var(--p-border)] hover:border-[color:var(--p-border-strong)] hover:bg-[color:var(--p-hint-bg)]"}`}>
              <StatusIcon status={{ is: m.is, sure: true }} size={22} />
              {m.label}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {PART.filter((p) => !ev.allDay || p.a === "online").map((p) => {
          const on = status.answer === p.a;
          return (
            <button key={p.a} type="button" disabled={busy} aria-pressed={on} aria-expanded={p.a === "online" ? undefined : time === p.a}
              onClick={() => (p.a === "online" ? void save(on ? null : "online") : setTime(time === p.a ? null : p.a))}
              className={`min-h-9 rounded-full border px-3 py-1 text-xs font-semibold text-[color:var(--p-text)] ${on || time === p.a ? "border-[color:var(--p-accent)] bg-[color:var(--p-hint-bg)]" : "border-[color:var(--p-border-strong)] hover:bg-[color:var(--p-hint-bg)]"}`}>
              {p.label}
            </button>
          );
        })}
      </div>
      {time && (
        <form className="flex flex-wrap items-center gap-2 text-sm" onSubmit={(e) => { e.preventDefault(); void save(time, String(new FormData(e.currentTarget).get("at"))); }}>
          <label className="flex items-center gap-2">{time === "late" ? "Here by about" : "Leaving about"}
            <input key={time} type="time" name="at" required defaultValue={status.answer === time && status.at ? status.at : time === "late" ? clockAt(ev.start, 30) : clockAt(ev.end, -30)} className={inputBase} />
          </label>
          <button className={btnSmall} disabled={busy}>Save</button>
        </form>
      )}
      {withNote && isOut && (
        <form className="grid gap-1.5" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void save(status.answer, status.at, String(f.get("note")), f.has("share")); }}>
          <div className="flex items-center gap-2">
            <input key={status.note ?? ""} name="note" maxLength={200} defaultValue={status.note ?? ""} placeholder="Add a note" aria-label="Note" className={`${inputBase} min-w-0 flex-1`} />
            <button className={btnSmall} disabled={busy}>Save</button>
          </div>
          <ShareNote key={String(status.shared)} defaultChecked={status.shared} />
        </form>
      )}
      {error && <p role="alert" className="text-sm text-[color:var(--p-error-text)]">{error}</p>}
      <p className={`text-xs ${muted}`}>
        {status.is === "yes" && !status.sure ? `${name} counted as coming unless you change it. ` : status.is !== "yes" && status.why && !status.sure ? `${status.why}. Tap Coming if ${whose || "you"} can make this one. ` : ""}
        <button type="button" onClick={onBlock} className="font-semibold text-[color:var(--p-accent)] underline underline-offset-2">Out for longer? Block out dates</button>
      </p>
    </div>
  );
}
