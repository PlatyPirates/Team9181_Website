"use client";
import { useMemo, useState, useTransition } from "react";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { AWAY_KINDS, clock, dayLabel, todayYmd, type Meeting } from "@/lib/attendance";
import { addAway, deleteAway, type ActionState } from "../actions";
import { Field, btnCta, inputCls, muted, panel } from "../_components/kit";

const weekday = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: "America/Chicago", weekday: "long" });

export function AwayForm({ meetings, preselect }: { meetings: Meeting[]; preselect: string | null }) {
  const [mode, setMode] = useState<"meetings" | "days">(meetings.length ? "meetings" : "days");
  const [picked, setPicked] = useState<Set<string>>(() => new Set(preselect ? [preselect] : []));
  const [kind, setKind] = useState<string>("away");
  const [state, submit, pending] = useKeptActionState<ActionState>(async (p: ActionState, fd: FormData) => {
    const r = await addAway(p, fd);
    if (r.ok) setPicked(new Set());
    return r;
  }, {});
  const val = (m: Meeting) => `${m.eventId}|${m.key}`;
  const days = useMemo(() => Array.from(new Set(meetings.map((m) => weekday(m.start)))), [meetings]);
  const toggle = (v: string) => setPicked((s) => { const n = new Set(s); if (n.has(v)) n.delete(v); else n.add(v); return n; });
  const everyDay = (d: string) => setPicked((s) => {
    const list = meetings.filter((m) => weekday(m.start) === d).map(val);
    const all = list.every((v) => s.has(v));
    const n = new Set(s);
    list.forEach((v) => (all ? n.delete(v) : n.add(v)));
    return n;
  });
  const today = todayYmd();

  return (
    <form onSubmit={submit} className={`${panel} space-y-4`}>
      <input type="hidden" name="mode" value={mode} />
      <fieldset>
        <legend className="mb-2 text-sm font-semibold text-[color:var(--p-text)]">What&apos;s happening?</legend>
        <div className="flex flex-wrap gap-2">
          {AWAY_KINDS.map((k) => (
            <label key={k.key} className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm ${kind === k.key ? "border-[color:var(--p-accent)] bg-[color:var(--p-hint-bg)] font-semibold text-[color:var(--p-accent)]" : "border-[color:var(--p-border)] text-[color:var(--p-text)]"}`}>
              <input type="radio" name="kind" value={k.key} checked={kind === k.key} onChange={() => setKind(k.key)} className="sr-only" />
              {k.label}
            </label>
          ))}
        </div>
      </fieldset>
      {(kind === "late" || kind === "early") && (
        <Field label={kind === "late" ? "About what time will you get there?" : "About what time will you leave?"}>
          <input type="time" name="at" required className={`${inputCls} max-w-[180px]`} />
        </Field>
      )}

      <div className="flex gap-2 text-sm">
        <button type="button" onClick={() => setMode("meetings")} className={`rounded px-3 py-1 ${mode === "meetings" ? "bg-[color:var(--p-hint-bg)] font-semibold text-[color:var(--p-accent)]" : muted}`}>Pick meetings</button>
        <button type="button" onClick={() => setMode("days")} className={`rounded px-3 py-1 ${mode === "days" ? "bg-[color:var(--p-hint-bg)] font-semibold text-[color:var(--p-accent)]" : muted}`}>Whole days (trip, vacation)</button>
      </div>

      {mode === "meetings" ? (
        meetings.length ? (
          <div>
            {days.length > 1 || meetings.length > 1 ? (
              <div className="mb-2 flex flex-wrap gap-2 text-xs">
                <span className={muted}>Every:</span>
                {days.map((d) => (
                  <button key={d} type="button" onClick={() => everyDay(d)} className="rounded border border-[color:var(--p-border)] px-2 py-0.5 text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)]">{d}</button>
                ))}
              </div>
            ) : null}
            <div className="grid max-h-[340px] gap-1.5 overflow-y-auto sm:grid-cols-2">
              {meetings.map((m) => (
                <label key={val(m)} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${picked.has(val(m)) ? "border-[color:var(--p-accent)] bg-[color:var(--p-hint-bg)]" : "border-[color:var(--p-border)]"}`}>
                  <input type="checkbox" name="occ" value={val(m)} checked={picked.has(val(m))} onChange={() => toggle(val(m))} className="size-4 accent-[color:var(--p-cta-bg)]" />
                  <span className="text-[color:var(--p-text)]"><b>{dayLabel(m.start)}</b> · {clock(m.start)}–{clock(m.end)}</span>
                  <span className={`ml-auto truncate text-xs ${muted}`}>{m.title}</span>
                </label>
              ))}
            </div>
          </div>
        ) : <p className={`text-sm ${muted}`}>No team meetings on the calendar in the next 8 weeks. Use whole days instead.</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="First day"><input type="date" name="from" required min={today} defaultValue={today} className={inputCls} /></Field>
          <Field label="Last day"><input type="date" name="to" min={today} className={inputCls} /></Field>
        </div>
      )}

      <Field label="Note (optional)" hint="Only you, mentors and Leads see it."><input name="note" maxLength={200} className={inputCls} /></Field>
      {state.error && <p className="text-sm text-[color:var(--p-error-text)]">{state.error}</p>}
      {state.ok && <p className="text-sm text-[color:var(--p-text)]">{state.message}</p>}
      <button type="submit" disabled={pending || (mode === "meetings" && !picked.size)} className={btnCta}>
        {pending ? "Saving…" : mode === "meetings" && picked.size > 1 ? `Save for ${picked.size} meetings` : "Save"}
      </button>
    </form>
  );
}

export function DeleteAway({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <button type="button" disabled={pending} onClick={() => start(async () => { await deleteAway(id); })} className={`text-xs underline ${muted}`}>
      {pending ? "…" : "Remove"}
    </button>
  );
}
