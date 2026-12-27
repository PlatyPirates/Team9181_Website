"use client";
import { useState } from "react";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { clock, dayLabel, duration, fromLocalInput, toLocalInput, type HoursFormat, type SessionRow } from "@/lib/attendance";
import { requestFix, type ActionState } from "../actions";
import { Field, btnCta, inputCls, muted, panel } from "../_components/ui";

const KINDS = [
  { key: "in", label: "I got there earlier", hint: "Change when you checked in." },
  { key: "out", label: "I forgot to check out / left at another time", hint: "Change when you checked out." },
  { key: "missing", label: "Add a time entry", hint: "Forgot to check in, or worked somewhere else." },
] as const;

type Mtg = { eventId: string; key: string; title: string; start: string; end: string };

export function FixForm({ sessions, kind: k0, session: s0, meeting, meetings = [], fmt = "d2", left }: {
  /** When they left, if it isn't the meeting's end. */
  left?: string;
  meetings?: Mtg[];
  fmt?: HoursFormat;
  sessions: SessionRow[];
  kind: "in" | "out" | "missing";
  session: string | null;
  meeting: { start: string; end: string; title: string } | null;
}) {
  const [kind, setKind] = useState<"in" | "out" | "missing">(k0);
  const [session, setSession] = useState(s0 ?? sessions[0]?.id ?? "");
  const [state, submit, pending] = useKeptActionState<ActionState>(requestFix, {});
  const s = sessions.find((x) => x.id === session);
  // New entry: the times are controlled so we can offer the meetings they overlap.
  const [nStart, setNStart] = useState(toLocalInput(meeting?.start));
  const [nEnd, setNEnd] = useState(toLocalInput(left ?? meeting?.end));
  const a = Date.parse(fromLocalInput(nStart) ?? "");
  const b = Date.parse(fromLocalInput(nEnd) ?? "");
  const overlap = kind === "missing" && a < b ? meetings.filter((m) => Date.parse(m.start) < b && Date.parse(m.end) > a) : [];
  const [link, setLink] = useState("");
  const linkVal = link === "none" ? "" : overlap.some((m) => `${m.eventId}|${m.key}` === link) ? link : overlap[0] ? `${overlap[0].eventId}|${overlap[0].key}` : "";
  if (state.ok) {
    return (
      <section className={panel}>
        <p className="text-[color:var(--p-text)]">{state.message}</p>
        <a href="/portal/attendance" className={`mt-3 ${btnCta}`}>Back to Attendance</a>
      </section>
    );
  }
  return (
    <form onSubmit={submit} className={`${panel} space-y-4`}>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold text-[color:var(--p-text)]">What happened?</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {KINDS.map((x) => (
            <label key={x.key} className={`cursor-pointer rounded-lg border p-3 text-sm ${kind === x.key ? "border-[color:var(--p-accent)] bg-[color:var(--p-hint-bg)]" : "border-[color:var(--p-border)]"}`}>
              <input type="radio" name="kind" value={x.key} checked={kind === x.key} onChange={() => setKind(x.key)} className="sr-only" />
              <span className="block font-semibold text-[color:var(--p-text)]">{x.label}</span>
              <span className={`block text-xs ${muted}`}>{x.hint}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {kind !== "missing" && (
        <Field label="Which session?">
          {sessions.length ? (
            <select name="session" value={session} onChange={(e) => setSession(e.target.value)} className={inputCls}>
              {sessions.map((x) => (
                <option key={x.id} value={x.id}>
                  {dayLabel(x.started_at)} · {clock(x.started_at)} – {x.ended_at ? clock(x.ended_at) : "still on deck"}
                  {x.ended_at ? ` (${duration(Date.parse(x.ended_at) - Date.parse(x.started_at), fmt)})` : ""}{x.auto_closed ? " · auto-closed" : ""}
                </option>
              ))}
            </select>
          ) : (
            <p className={`text-sm ${muted}`}>No sessions in the time you can fix. Pick &quot;Add a time entry&quot;.</p>
          )}
        </Field>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {(kind === "in" || kind === "missing") && (
          <Field label="I got there at" hint={kind === "in" && s ? `Now: ${clock(s.started_at)}` : meeting ? `${meeting.title} started ${clock(meeting.start)}` : undefined}>
            {kind === "missing" ? (
              <input type="datetime-local" name="start" required className={inputCls} value={nStart} onChange={(e) => setNStart(e.target.value)} />
            ) : (
              <input key={`in-${session}-${kind}`} type="datetime-local" name="start" required className={inputCls}
                defaultValue={toLocalInput(meeting && s && Date.parse(meeting.start) < Date.parse(s.started_at) ? meeting.start : s?.started_at)} />
            )}
          </Field>
        )}
        {(kind === "out" || kind === "missing") && (
          <Field label="I left at" hint={kind === "out" && s?.ended_at ? `Now: ${clock(s.ended_at)}` : meeting ? `${meeting.title} ends ${clock(meeting.end)}` : undefined}>
            {kind === "missing" ? (
              <input type="datetime-local" name="end" required className={inputCls} value={nEnd} onChange={(e) => setNEnd(e.target.value)} />
            ) : (
              <input key={`out-${session}-${kind}`} type="datetime-local" name="end" required className={inputCls}
                defaultValue={toLocalInput(s?.ended_at ?? meeting?.end)} />
            )}
          </Field>
        )}
      </div>

      {kind === "missing" && (
        <Field label="Link to a meeting" hint={overlap.length ? "Linked time counts as meeting attendance. Pick None for work outside a meeting." : "No meeting overlaps these times, so this counts as tracked hours."}>
          <select name="meeting" value={overlap.length ? linkVal : ""} onChange={(e) => setLink(e.target.value || "none")} disabled={!overlap.length} className={inputCls}>
            <option value="">None</option>
            {overlap.map((m) => (
              <option key={`${m.eventId}|${m.key}`} value={`${m.eventId}|${m.key}`}>
                {m.title} · {dayLabel(m.start)} {clock(m.start)} – {clock(m.end)}
              </option>
            ))}
          </select>
        </Field>
      )}

      {kind === "missing" && (
        <Field label="What did you do?" hint='Shown to whoever approves it and saved with the entry. For example "wired the intake motors and tested the arm code".'>
          <textarea name="description" required minLength={5} maxLength={1000} rows={3} className={inputCls} />
        </Field>
      )}

      <Field label="Why?" hint='A few words is plenty, for example "phone died" or "forgot to scan".'>
        <input name="reason" required minLength={2} maxLength={500} className={inputCls} />
      </Field>
      {state.error && <p className="text-sm text-[color:var(--p-error-text)]">{state.error}</p>}
      <button type="submit" disabled={pending || (kind !== "missing" && !sessions.length)} className={btnCta}>
        {pending ? "Sending…" : "Send for approval"}
      </button>
    </form>
  );
}
