"use client";
import { useState } from "react";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { clock, dayLabel, duration, toLocalInput, type HoursFormat, type SessionRow } from "@/lib/attendance";
import { requestFix, type ActionState } from "../actions";
import { Field, btnCta, inputCls, muted, panel } from "../_components/ui";

const KINDS = [
  { key: "in", label: "I got there earlier", hint: "Change when you checked in." },
  { key: "out", label: "I forgot to check out / left at another time", hint: "Change when you checked out." },
  { key: "missing", label: "I forgot to check in at all", hint: "Add a whole session." },
] as const;

export function FixForm({ sessions, kind: k0, session: s0, meeting, fmt = "d2" }: {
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
            <p className={`text-sm ${muted}`}>No sessions in the time you can fix. Pick &quot;I forgot to check in at all&quot;.</p>
          )}
        </Field>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {(kind === "in" || kind === "missing") && (
          <Field label="I got there at" hint={kind === "in" && s ? `Now: ${clock(s.started_at)}` : meeting ? `${meeting.title} started ${clock(meeting.start)}` : undefined}>
            <input key={`in-${session}-${kind}`} type="datetime-local" name="start" required className={inputCls}
              defaultValue={kind === "in" ? toLocalInput(meeting && s && Date.parse(meeting.start) < Date.parse(s.started_at) ? meeting.start : s?.started_at) : toLocalInput(meeting?.start)} />
          </Field>
        )}
        {(kind === "out" || kind === "missing") && (
          <Field label="I left at" hint={kind === "out" && s?.ended_at ? `Now: ${clock(s.ended_at)}` : meeting ? `${meeting.title} ended ${clock(meeting.end)}` : undefined}>
            <input key={`out-${session}-${kind}`} type="datetime-local" name="end" required className={inputCls}
              defaultValue={toLocalInput(kind === "out" ? s?.ended_at ?? meeting?.end : meeting?.end)} />
          </Field>
        )}
      </div>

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
